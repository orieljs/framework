---
"@orieljs/framework": patch
---

Hardening: sessions, sign-in, the console, tests and packaging.

**Breaking**

- Database sessions no longer store the visitor's IP address and browser. To keep storing them, set `client_details: true` in `config/session.ts`; the columns are already in the `sessions` table.
- The SQLite, S3 and Vercel Blob drivers are installed separately, as `pg` and `mysql2` already were: `npm install better-sqlite3` for SQLite on Node (Bun has SQLite built in), `npm install @aws-sdk/client-s3 @aws-sdk/s3-request-presigner` for an `s3` disk, and `npm install @vercel/blob` for a `blob` disk. A driver that's missing says so the first time it's used, with the command for your package manager. On Vercel, the function now carries only the drivers in your `dependencies`.
- A Live upload's `store()` and `storeAs()` move the temporary file instead of copying it. A second `store()` on the same upload, or `temporaryUrl()` after it, throws `UploadAlreadyStoredError`: reset the property after storing it.
- `TwoFactor.enableApp()` on a user whose authenticator app already works throws `TwoFactorAppAlreadyEnabledError` instead of quietly replacing it. Call `TwoFactor.disableApp(user)` first.
- `DB_URL` and `DB_CONNECTION` no longer reach your tests, so a production address in `.env` can't. To run the tests on PostgreSQL or MySQL, set `TEST_DATABASE_URL`.
- A command registered as a class gets a new instance for each run.

**New**

- `auth.session`: a new password, or a password reset, ends the user's other sessions on their next request, while the session that changed it stays signed in. Sessions from before the upgrade carry on. `Auth.logoutOtherDevices(password)` ends the other sessions without a new password, and `Auth.logoutCurrentDevice()` signs out here only. The starter kits add the middleware to the `web` group.
- `secret()` hides what's typed in a terminal, and Ctrl-C at a question ends the command with exit code 130. In tests, `t.artisan(...).withAnswers(...)` answers a command's questions.
- `TEST_DATABASE_URL` runs the tests on that PostgreSQL or MySQL database, one file at a time, and refuses the app's own database. Each run says which database it is on. `RefreshDatabase` and `DatabaseMigrations` never empty the database `.env` points at.
- `TwoFactor.hasApp(user)`, and `totpCode` from `@orieljs/framework` for tests.
- `<Pagination>` takes `buttonClass` and `currentClass`.
- Live tests see the cookies given with `t.withCookie()`, and `component.cookies()` shows what the last action queued.
- JSX writes React's SVG props (`strokeWidth`, `clipPath`, `xlinkHref` and the rest) as SVG attributes.
- `MissingPackageError`, and the Blob disk's `blobStoreUrl()`, `BlobClientLike` and `VercelBlobDiskConfig` from `@orieljs/framework`.

**Fixed**

- Pages that read and write no cookies work without `APP_KEY`, and a cookie the app never set (an analytics one) no longer breaks a page on an app without a key.
- A library's stylesheet `@import`ed from your app's CSS keeps its class names when the build scrambles them.
- A command can use `#private` fields and methods.
- `RefreshDatabase` decides whether a database is in memory by its driver, so a PostgreSQL run is never mistaken for SQLite.
- Bun's SQLite waits up to 5 seconds for a lock, as better-sqlite3 does.
- `nodemailer` is updated to 10.3.1, for its address parsing and SMTP login advisories.

**Upgrading**

- Install the drivers your app uses (above). A new app made with `create-oriel-app` has `better-sqlite3` on Node.
- To end other sessions on a new password, add the middleware in `bootstrap/app.ts`: `middleware.web({ append: [AuthenticateSession] })`, with `AuthenticateSession` imported from `@orieljs/framework`. Nobody is signed out by adding it.
- In `vitest.config.ts`, replace `env: { ...TESTING_ENVIRONMENT }` with `...testingConfig()`, imported from `@orieljs/framework/testing`, to get `TEST_DATABASE_URL`.
- On a `blob` disk, `npm audit` reports an advisory in `zod`, which `@vercel/blob` brings in through Vercel's own packages. Until Vercel releases a fix, `"overrides": { "zod": "^4.6.6" }` in `package.json` gives them the fixed version.
