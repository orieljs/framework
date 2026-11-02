---
"@orieljs/framework": patch
---

Two-factor login, Vercel Blob and Cron, and Live on cached pages.

**New**

- Two-factor login. With `two_factor: { enabled: true }` in `config/auth.ts`, a correct password asks for a second factor: a 6-digit code sent by email (the default, nothing to set up), or one from an authenticator app the user sets up with a QR code, with one-time recovery codes. `TwoFactor.attempt()` takes the place of `Auth.attempt()` in your login controller, and `TwoFactor.verify()` completes the login on the challenge page, behind the `two-factor.challenge` middleware. `oriel two-factor:install` writes the migration for its four columns on `users`. The starter kits gain pages for it later. See https://orieljs.vercel.app/docs/two-factor.
- A Vercel Blob disk. `Storage.disk('blob')` keeps files in a Vercel Blob store, so they outlive a Vercel function; Vercel sets `BLOB_READ_WRITE_TOKEN` when a store is connected to the project, and `BLOB_ROOT` keeps a preview's files apart. See "The Vercel Blob driver" in https://orieljs.vercel.app/docs/storage.
- Scheduled tasks on Vercel. When your app schedules anything, `oriel vercel:build` adds a Vercel cron that calls the scheduler, daily at 03:00 UTC (`--cron=` sets another time on a paid plan). With `CRON_SECRET` set in the project, each call runs every task that fell due since the previous one, once. See "Scheduled tasks" in https://orieljs.vercel.app/docs/deployment.
- Live components on cached pages. A page cached at a CDN without a session (`cache.headers`, with `StartSession` and `VerifyCsrfToken` left out) can carry Live components: before its first update, the client gets a session and its CSRF token from `/oriel/live/session`, once for the page. See "Pages cached without a session" in https://orieljs.vercel.app/docs/live.
- `ConsoleKernel.bootstrap()` loads the app's commands and `routes/console.ts` once, outside the console too, and `Schedule.dueBetween(from, to)` lists the tasks due in an interval.

**Upgrading**

- Nothing is required. To use the new disk in an existing app, add it to `config/filesystems.ts`: `blob: { driver: 'vercel-blob', token: env('BLOB_READ_WRITE_TOKEN'), url: env('BLOB_URL'), root: env('BLOB_ROOT', '') }`.
- A class of your own that implements the `ConsoleKernel` contract (a test fake) needs a `bootstrap()` method.
