# Database backups

The **Database backup** workflow (`.github/workflows/backup.yml`) runs every Sunday at 03:17 UTC:

1. It dumps the whole database with `mongodump`.
2. It encrypts the dump with your passphrase (AES-256, using `gpg`).
3. It keeps the encrypted file as a workflow artifact for 90 days.

You can also start a backup by hand: go to **Actions → Database backup → Run workflow**.

This repository is public. Anyone signed in to GitHub can download its artifacts, so they only ever hold the **encrypted** file. The backup is useless without your passphrase.

## Setup (once)

1. **Make a read-only database user** for backups. In MongoDB Atlas, go to **Database Access → Add New Database User** and give it the **Read Any Database** role, or `read` on your database. Then copy its connection string. A read-only user means a leak of this secret can't change or delete anything.
2. **Add two repository secrets.** Go to **Settings → Secrets and variables → Actions → New repository secret**:
   - `BACKUP_DATABASE_URL`: that connection string, `mongodb+srv://backup-user:…@…/your-db-name`.
   - `BACKUP_PASSPHRASE`: a long random passphrase, at least 20 characters. **Save it in your password manager.** Without it, no backup can be restored, and GitHub won't show it to you again.
3. **Allow GitHub to reach the database.** The workflow connects from GitHub's servers. If Atlas **Network Access** only allows certain IPs, the backup can't connect. Render's free tier usually needs `0.0.0.0/0` as well.
4. **Run it once by hand** to check it works. The run fails with a clear message if a secret is missing.

## Restore

1. Download the artifact from the workflow run and unzip it. You'll get `portfolio-backup-….archive.gz.gpg`.
2. Decrypt it and restore it. You'll be asked for the passphrase:

```sh
gpg --decrypt portfolio-backup-….archive.gz.gpg > backup.archive.gz

# Look at what's inside first (restores nothing):
mongorestore --archive=backup.archive.gz --gzip --dryRun -v

# Restore into a NEW database to check it, without touching the live one:
mongorestore --uri "mongodb+srv://…/" --archive=backup.archive.gz --gzip \
  --nsFrom 'your-db-name.*' --nsTo 'restore_check.*'
```

To replace the live data, run the same command without `--nsFrom`/`--nsTo` and add `--drop`. Collections in the backup then replace the current ones. Use a user with write access for this. The read-only backup user can't restore.

`mongorestore` and `gpg` are in the [MongoDB Database Tools](https://www.mongodb.com/try/download/database-tools) and GnuPG. The `mongo:7` Docker image also includes `mongorestore`.

## Admin backups

The admin's **Settings → Backup** download still works. It is unencrypted JSON of your content and messages, restorable from the same page. The scheduled backup is the full database, so it also covers visitor logs, SEO settings and your admin account.
