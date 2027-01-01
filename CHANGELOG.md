# Changelog

What changed in the portfolio API, newest first. The running version is reported by `GET /api/health` and shown in the admin's footer.

Version numbers follow [semantic versioning](https://semver.org):

- **Major** (2.0.0): the site or the admin must change to keep working with the API.
- **Minor** (1.1.0): something new, and existing clients keep working.
- **Patch** (1.0.1): a fix, with nothing new.

## How to update this file

Every pull request that changes how the app behaves raises the version and adds an entry here:

1. Run `npm version minor --no-git-tag-version` (or `patch`, or `major`). It updates `package.json` and `package-lock.json`.
2. Add an entry at the top of the list below, with the same version number.

If `development` already has a version that is not on `main` yet, add to that entry instead, and raise the number only if your change needs a bigger step.

## 1.2.0 (2027-01-01)

- The project map on the site's home page is now stored in the database and sent as `homeMap` with the portfolio. `PUT /api/portfolio/home-map` replaces it: up to four apps, a middle box and up to three services. Backups include it.
- On the first start, if the Home Ledger project exists and no map was ever saved, its map is saved as the starting point.
- The home page intro has a `headline`. Words between _stars_ are shown in the accent colour.
- The contact form accepts an optional subject. It is stored with the message, can be searched, and is used in the notification email.
- The confirmation email to visitors now says "Full-Stack Web Developer".

## 1.1.0 (2027-01-01)

- Visits now store the visitor's country as a two-letter code, when the site sends one. Visits recorded before this have no country.
- `GET /api/visitors/stats` also returns `countryBreakdown`: visits from people in the last 30 days, by country.
- The Prisma client is generated on every build, and the database's collections and indexes are brought in line with the schema on every start (`prisma db push`). Documents are not changed. If that fails, the reason is logged and the API starts anyway.
- Because of this, the 180-day limit on visitor logs also takes effect on databases that were missing the index it needs. Set `VISITOR_LOG_RETENTION_DAYS=0` before deploying to keep every visit.

## 1.0.0 (2026-12-29)

The first numbered release. It has the same features as the API that was already live. Everything below shipped as 0.1.0, so it is listed by release date.

### Released 2026-12-29

- Added the `/uses` page: the API stores it and the admin can edit it.
- Added two-step sign-in with an authenticator app and recovery codes.
- Added a weekly encrypted database backup.
- Login and the contact form now have separate rate limits, so contact messages can't lock the admin out.
- Request logs no longer include password-change fields or sign-in codes.

### Released 2026-12-25

- Added password change for the admin. It signs out every other session.
- Added location and languages to the About section.
- The health check reports the API's version and deployed commit.
- New SEO settings start empty instead of with placeholder text.

### Released 2026-12-09 and 2026-12-10

- Restoring a backup is all or nothing: a failed restore changes nothing.
- Drafts, private items and scheduled posts are hidden from the public site.
- Duplicate, missing and invalid data return clear errors instead of a server error.
- Added a blog view counter endpoint.
- Visitor logs expire after 180 days by default.

### Released 2026-12-07 and 2026-12-08

- Tightened sign-in, the contact form, uploads, share images and SEO settings.
- The login token is only set as an httpOnly cookie and is no longer in the response.
- Fixed the route that updates a single item.
- The contact email can be changed from the admin.

### Before December 2026

Built the API: Express and TypeScript with Prisma on MongoDB, Cloudinary uploads, Redis caching, visitor tracking and automated checks. See the git history for details.
