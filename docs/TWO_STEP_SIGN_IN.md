# Two-step sign-in

With two-step sign-in on, the admin asks for your password and then a 6-digit code from an authenticator app (Google Authenticator, 1Password, Authy and so on). It is off until you turn it on in the admin, under **SEO & Settings → Two-step sign-in**.

## Recovery codes

Turning it on shows ten recovery codes, once. **Save them in your password manager.** Each one works one time in place of the app's code. You can make a new set in the same place, which cancels the old one.

## If you lose your phone

1. Sign in with your password and a recovery code.
2. In **SEO & Settings → Two-step sign-in**, turn it off with your password and another recovery code.
3. Turn it on again with your new phone.

## If you lose your phone and your recovery codes

Anyone who can edit the database can turn it off:

1. In MongoDB Atlas, open **Browse Collections** and find your record in the `Admin` collection.
2. Edit it, delete the `twoFactorEnabledAt` field, and save.
3. Sign in with just your password, and set it up again.

## Replacing `JWT_SECRET`

The authenticator key is stored encrypted with a key made from `JWT_SECRET`. After you replace `JWT_SECRET`, codes from your app stop working, but recovery codes still work. The simplest way is to turn two-step sign-in off first, replace the secret, then turn it on again.

## How it works

| Endpoint                            | Body                         | What it does                                                            |
| ----------------------------------- | ---------------------------- | ----------------------------------------------------------------------- |
| `POST /api/auth/login`              | `email`, `password`, `code?` | Without a code, answers `{twoFactorRequired: true}` and signs nobody in |
| `GET /api/auth/2fa`                 |                              | `{enabled, recoveryCodesLeft}`                                          |
| `POST /api/auth/2fa/setup`          | `password`                   | Makes a key; returns it with the link for the QR code                   |
| `POST /api/auth/2fa/enable`         | `code`                       | Turns it on, signs out other sessions, returns the codes                |
| `POST /api/auth/2fa/disable`        | `password`, `code`           | Turns it off                                                            |
| `POST /api/auth/2fa/recovery-codes` | `password`, `code`           | Replaces the recovery codes                                             |

- Codes follow RFC 6238 (SHA-1, 6 digits, 30 seconds). The code before and after the current one also work, for clocks that are slightly off.
- Each code works once.
- After 10 wrong app codes in 15 minutes, from any address, only recovery codes work until the 15 minutes are over.
