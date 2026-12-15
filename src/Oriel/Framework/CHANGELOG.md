# @orieljs/framework

## 0.1.0-beta.5

### Patch Changes

- A fix release: an `oriel` command or a stopped server always ends on Node 24 and later. Nothing has to change in an app.

  **Fixed**

  - An `oriel` command, or a server that was told to stop, could finish its work and then never end, rarely, on Node 24 and later ([nodejs/node#67596](https://github.com/nodejs/node/issues/67596)). Exit codes are the same.

  **Upgrading**

  Follow the [upgrade guide](https://orieljs.vercel.app/docs/upgrade) from 0.1.0-beta.4.

## 0.1.0-beta.4

### Patch Changes

- A fix release: the file cache's locks hold after a crash, and a redirect's response has its exact type. Nothing has to change in an app.

  **Changed**

  - A redirect's `toResponse()` is typed as the `HttpResponse` it gives, and the request is optional.

  **Fixed**

  - On the `file` cache store, a lock left by a process that crashed could go to two waiting processes at once, so a count was lost or two `add()` calls both succeeded. It now has one holder, however many are waiting.

  **Upgrading**

  Follow the [upgrade guide](https://orieljs.vercel.app/docs/upgrade) from 0.1.0-beta.3.

## 0.1.0-beta.3

### Patch Changes

- Requests are served on Node's own objects instead of web ones. On the same machine, one process answers 76% more plain text requests than beta.2 and 23% more of a page of 20 database rows, and a server on every core about twice as much plain text. Middleware and routes keep working as they are written, with a few exceptions the upgrade guide lists.

  **New**

  - `HttpResponse`, Oriel's own response: every member of a web `Response`, headers that can always be changed, and `toWeb()` for a library that needs the real one.
  - `Cache.touch(key, seconds)` gives a key a new expiry and leaves its value alone, on every cache store.

  **Changed**

  - `next()`, `response()`, `redirect().toResponse()`, `JsonResource.toResponse()`, `ExceptionHandler.render()` and `Router.dispatch()` give an `HttpResponse`, so `instanceof Response` is false on them. A middleware or a route may still return a web `Response`.
  - A response is changed in place as it goes out, so one kept in a variable and returned for a second request is refused with a 500.
  - Header values and a response's `statusText` are checked when they're set.
  - A text response with no `Content-Type` is `text/plain;charset=UTF-8` on Node too.
  - A custom cache store needs `touch(key, seconds)`.
  - A new app's Tailwind is 4.3.5, and the Solid kit's `solid-js` 1.9.20.

  **Fixed**

  - A header a server can't send, and a file that can't be opened, are a logged 500 instead of a cut connection.
  - A rate limit whose count vanished in the middle of its window (expired or cleared at that moment) ends with the window; its new count had no expiry. An attempt taken back after its window ended no longer lets extra attempts through later.
  - The `file` cache store keeps a value whose number of seconds isn't a whole number of milliseconds; it read as missing.

  **Upgrading**

  Follow [the upgrade guide](https://orieljs.vercel.app/docs/upgrade) from 0.1.0-beta.2 to 0.1.0-beta.3.

## 0.1.0-beta.2

### Patch Changes

- A new app gets vite 8.4.1 and vitest 5.1.2, and one made from the Angular kit `@angular/build` 21.2.32: the versions beta.1 pinned have advisories for the development server and the test runner. And on MySQL, the database cache store no longer fails when many requests count one new key at once.

  **Fixed**

  - On MySQL, the `database` cache store's `increment()`, which the rate limiter and two-factor's attempt counts use, no longer throws a deadlock when many requests count a new key at once: its transaction runs again up to five times instead of once.

  **Changed**

  - A new app's `vite` is 8.4.1 and its `vitest` 5.1.2 (were 8.3.1 and 5.0.1); the Angular kit's `@angular/build` is 21.2.32 (its own vite 7.3.8, was 7.3.6). A new app's full `npm audit`, development dependencies included, finds nothing.

  **Upgrading**

  Follow [the upgrade guide](https://orieljs.vercel.app/docs/upgrade) from 0.1.0-beta.1 to 0.1.0-beta.2.

## 0.1.0-beta.1

### Patch Changes

- beta.0's speed work, measured: what paid stays, three changes that didn't are gone. With the fixes beta.0's review and its benchmark found.

  **Breaking**

  - A query's `update()` sends a string written to a date column as given, as before beta.0: the database reads it (`'2026-01-05 00:00:00'`, PostgreSQL's `'infinity'`). Numbers (Unix seconds) and `Date`s are still stored as a save stores them.

  **New**

  - `TwoFactor.storedRecoveryCodes(user)` reads a user's recovery codes without making them; the Inertia kits' recovery-codes route uses it.
  - A new app sizes each process's database pool from `DB_POOL_MAX` (10 by default). With `serve --workers`, every worker has its own pool: the deployment guide shows how to stay under the database's connection limit.

  **Fixed**

  - A session clean-up that fails (two processes deleting expired sessions at once can deadlock) is reported, and the request is answered as usual.
  - A page `cache.headers` held back behind a 304, sent because a cookie was added on its way out, gets the scrambled build's class names.
  - After a page-wide `o:submit-window-once` or `-document-once` has run, other forms submit natively again; the directive's own form stays prevented.
  - Showing the recovery codes in the Inertia kits never makes new ones the user doesn't see.
  - The Vue and Svelte kits' two-factor pages fetch their QR code and setup key only when their state changes.
  - The file cache store takes over a lock left by a process that ended at once, and two processes can't both take one stale lock.
  - A `JobQueued` listener that throws for a chain's next job is reported; the finished job still counts as done in its batch.
  - A `belongsTo()` called outside a relation method is named after the related model; an override that calls `super.author()` keeps `author`.
    - An empty `DB_POOL_MAX` falls back to a pool of 10 (mysql2 read 0 as no limit).

  **Changed**

  - Oriel's global middleware are built for each request again, as before beta.0 (building them once measured no faster): an `app.resolving()` callback on one runs on every request.
  - The file cache store's lock files name their holder (`host/pid/…`, and on Linux the PID namespace).

  **Speed**

  Measured on one machine (8 cores, 16 threads), one Oriel process against alpha.16 on the same benchmark: plain text 4,482 → 7,248 requests/s, JSON 4,430 → 7,900, a database row 1,784 → 2,038, a page with a session (returning visitor) 700 → 1,059, a page of 20 rows 543 → 634 (PostgreSQL); a page with a session on SQLite in WAL mode about 3× alpha.16's. `oriel serve --workers=auto` serves on every core.

  **Upgrading**

  Follow [the upgrade guide](https://orieljs.vercel.app/docs/upgrade) from 0.1.0-beta.0 to 0.1.0-beta.1.

## 0.1.0-beta.0

### Patch Changes

- The first beta: the fixes from an audit of the whole framework, `oriel serve --workers`, and SQLite in WAL mode by default.

  **Breaking**

  - `cache.headers` leaves a page alone when a cookie is added on its way out: a `web` route no longer sends its `Cache-Control` or `ETag`. Serve a page a CDN keeps from a route without the session.
  - URLs Oriel builds encode `!`, `'`, `(`, `)` and `*` in their query strings, as Laravel's do. Signed links sent before still validate.
  - Queue workers and scheduled tasks pause while the app is down: `queue:work --force` and `evenInMaintenanceMode()` keep one running.
  - A dotted `doesntHave()` and `whereDoesntHave()` mean what Laravel's do (the guide shows the old meaning).
  - A factory's own attributes and states win over `for()`, and `createMany()` makes one `for()` parent for all its records. A `UserFactory` that overrides `attributesFor()` passes its third argument on.
  - A number written to a `date` or `datetime` attribute is Unix seconds; a query's `update()` applies the model's date casts.
  - `associate()` loads the parent under the relation method's name.
  - Types: an accessor over a column types the attribute as its return type, on the model and in page props; an assignment to the property takes that type too (use `setAttribute()` for the column's). Run `node oriel model:types`.
  - Types: the first argument of `firstOrCreate()`, `firstOrNew()`, `updateOrCreate()` and `createOrFirst()` takes columns only.
  - `TwoFactor.disableApp()` forgets the recovery codes, and `confirmApp()` always makes new ones.
  - The code that confirmed an authenticator app can't also complete a login, as in Fortify: a test that confirms and then signs in takes the app's next code.
  - `collect()` on validated input returns a Collection (an `Enumerable` through the `HttpRequest` contract).
  - The Inertia kits' two-factor page fetches its QR code, setup key and recovery codes as JSON. An app made from a kit keeps its page until it copies the new one (the guide lists the files).
  - Page types name a relation with capitals in a row as `toJSON()` does: `latest_pdf`, not `latest_p_d_f`.
  - The Live client reloads the page on a 423 only for `password.confirm`'s answer.
  - An unchanged encrypted cookie goes back with the value the browser sent.
  - SQLite file databases run in WAL mode, with `synchronous: 'normal'` and a 5 s `busy_timeout`, unless the connection sets those keys. A file in WAL mode can't be opened from a read-only folder.
  - In production, `oriel down` and `oriel up` (file driver), a new build's class names, and a new file at the top of `public` take effect within a second.
  - Contracts and types gained members: `MiddlewareConfigurator.getGlobalMiddleware()`, `ScheduledEvent.evenInMaintenanceMode()` and `runsInMaintenanceMode()`, `RateLimiter.decrement()`, and `workers` on `ResolvedServeOptions` and `RunningServer`.

  **New**

  - `oriel serve --workers=<n|auto>` and `serve({ workers })`: one process per core, with Node's cluster (and Bun's `reusePort` on Linux); a worker that dies is replaced.
  - SQLite connection settings: `journal_mode`, `synchronous` and `busy_timeout`.
  - `queue:work --force`, `queue:listen --force` and a scheduled task's `evenInMaintenanceMode()`.
  - The Live kit's `throttle(key, field)` fails the action with a message on the form's field.
  - A warning at boot and in `about` when an `smtp` mailer is configured and `nodemailer` isn't installed.

  **Fixed**

  - 413 and 400 answers raised while a request is read carry the CORS headers; `RenameClasses` stays the outermost middleware; `make:provider` handles a trailing comma; a `booted()` callback added while booting runs once; `__()` replaces in one pass; `Str.limit()` counts characters, not UTF-16 units.
  - `serve --watch --env=<e>` passes the environment on; the maintenance bypass cookie is `Secure` on https; `oriel down` writes its file in one step.
  - `refresh()` skips pivot data; the `hashed` cast keeps a hash made at a lower cost; `whenCounted()` names its key once; typed writes take a boolean for a `tinyint(1)` column and a `Date` for a `timestamp` cast.
  - The file cache store counts atomically across requests and processes; `RateLimiter.attempt()` holds its limit under requests at once; an emailed two-factor code isn't sent again within `resend_after`; the password is rehashed at login only when no challenge follows; a chain's next job dispatches `JobQueued`.
  - The kits' two-factor pages: the setup form starts empty, Svelte's and Angular's challenge move the focus to the field they show, a blank recovery code gets its error, and a challenge with no pending login sends the visitor to log in.
  - `o:submit` always prevents the browser's own submission, `-once` included; with `-self`, a form inside the element submits as usual.
  - A response known in full is sent in one write with a `Content-Length`; global middleware are built once per app; the console's REPL loads only when `tinker` runs.
  - 46 statements in the docs now say what the code does.

  **Upgrading**

  Follow [the upgrade guide](https://orieljs.vercel.app/docs/upgrade) from 0.1.0-alpha.16 to 0.1.0-beta.0.

## 0.1.0-alpha.16

### Patch Changes

- The beta's backlog: CORS, rate limiters, maintenance mode, API resources, two-factor in the kits, typed model writes and more.

  **Breaking**

  - A route middleware that returns nothing is an error, as a global one is: return what `next(request)` gives.
  - `throttle` runs before route model binding: a throttled request no longer looks its model up, and a missing model's 404 counts toward the limit.
  - `api/*` routes send CORS headers (any origin, no credentials) and answer a preflight `OPTIONS` with 204. `node oriel install:api` writes `config/cors.ts` to change it.
  - Form fields and query keys nested deeper than 64 brackets answer 400.
  - `serve()` and `oriel serve` read `HOST`, then `SERVER_HOST`, when given no host; Node's keep-alive is 65 seconds.
  - Every command takes `-n`, `-q`, `-v`, `-V` and `--env`; `--env=<e>` runs the app under that environment, loading `.env.<e>`.
  - `oriel serve` boots the app as `public/index.ts` does: factories, `app/Console/Commands` and `routes/console.ts` aren't loaded in the server.
  - `make:policy` without `--model` writes an empty policy.
  - `@orieljs/framework` no longer exports Oriel's internal helpers (the list is in the upgrade guide).
  - A queue connection's `after_commit: true` holds jobs, queued listeners, mail and notifications dispatched inside a transaction until it commits, and drops them on rollback.
  - A route parameter whose `where()` takes slashes keeps them in `route()`'s URLs.
  - `alpha`, `alpha_num` and `alpha_dash` accept letters of every script; `alpha:ascii` keeps ASCII only.
  - A form request's `prepareForValidation()`, `after()` and `stopOnFirstFailure` are used.
  - The queue, mail, notifications and the scheduler dispatch Laravel's events, which `Event.fake()` with no list records too. A `MessageSending` listener that returns `false` stops the message, so `sendNow()` may resolve `undefined`.
  - On Vercel, work after the response goes to `waitUntil()`.
  - `ioredis` and `nodemailer` no longer come with Oriel: install `ioredis` for Redis, and `nodemailer` for SMTP in an app made before this release. `makeRedisClient()` returns a promise.
  - Seven contracts gained members, and some classes' signatures changed (the upgrade guide lists them): a test double or subclass takes the new shape.
  - The Live client reloads the page when an update answers 423, as on 401.
  - An eager `limit()` on a `hasManyThrough` applies to each model.
  - Factory results with a count, `createMany()` and an Eloquent paginator's `getCollection()` are Eloquent collections.
  - `find()` given a key typed `unknown` returns a model or a collection.
  - With `types/models.d.ts`, model writes and relation names are checked; page prop types follow `visible`, appends and loaded relations; `with()` and `load()` types carry what they load. Run `node oriel model:types` again.

  **New**

  - CORS, as Laravel 11's: `HandleCors` and `config/cors.ts`.
  - Named rate limiters: `RateLimiter.for()`, `Limit.perMinute(…).by(…)`, `throttle:<name>`, `RateLimiter.attempt()`.
  - Maintenance mode: `oriel down` with `--secret`, `--render`, `--retry`, `--refresh` and `--redirect`, and `oriel up`, on a file or a shared cache store.
  - API resources: `JsonResource`, `ResourceCollection` and `make:resource`, typed in Inertia pages.
  - Two-factor login in the browser starter kits (an authenticator app, recovery codes, off until a user sets it up) and `password.confirm` with its page.
  - Typed model writes and relation names, and page prop types with loaded relations, appends and `visible`, from `types/models.d.ts`.
  - Global command options, `cache:clear` and `cache:forget`.
  - Form requests' `prepareForValidation()`, `after()` and `stopOnFirstFailure`, and `request().safe()`.
  - `DB.afterCommit()`, and `dispatch(…).afterCommit()` and `beforeCommit()`.
  - Laravel's job, mail, notification and scheduled task events.
  - `trustHosts()` (off by default), `trimStrings()` and `convertEmptyStringsToNull()` exceptions, and `remove()` for global middleware.
  - `report()` and `rescue()`; a route returning a TSX element renders it.
  - A local disk with `serve: true` has `temporaryUrl()`.
  - `make:provider` registers its provider; `oriel test` passes options it doesn't know to Vitest.
  - `TwoFactor.appSetup()`.
  - New docs: Oriel for Laravel developers, API resources, and Live in an Inertia app; the lists of middleware aliases, facades, commands and `serve()` options are kept complete by tests.

  **Fixed**

  - `has()`, `withCount()` and eager limits on a `hasManyThrough` whose related or through table is the parent's.
  - The Live kit throttles its password change and verification mail, and its user menu shows a new email at once.
  - A `*` in `Precognition-Validate-Only` matches the rules under it.
  - A new app's `User` casts `password` as `hashed`, and its `config/app.ts` reads `ASSET_URL`.
  - Each package's description on npm says what it does; the database README and the Live page say what the code does.

  **Upgrading**

  Follow [the upgrade guide](https://orieljs.vercel.app/docs/upgrade) from 0.1.0-alpha.15 to 0.1.0-alpha.16.

## 0.1.0-alpha.15

### Patch Changes

- Fixes: sign-in, the queue, the database, scrambling, and versions in new apps.

  **Breaking**

  - New apps pin every Oriel package to the exact version they were made with, so a later release changes nothing until you move to it. Move with `npm install --save-exact` (or `-E` with pnpm, Yarn and Bun) on all your `@orieljs/*` packages at once: the new [upgrade guide](https://orieljs.vercel.app/docs/upgrade) says how. An app made before keeps its `^` ranges; pin it the same way.
  - `find()` with an array returns a collection of the models it found, as Laravel's does.
  - Two app classes with the same name are stored in a queued job by their folder, as `Events.OrderShipped` and `Mail.OrderShipped`; a class whose name is its own keeps it. Deploy your app and its workers together.
  - A `limit()` or `offset()` in an eager-load constraint applies to each model, as in Laravel 11 (SQLite 3.25, MySQL 8 or PostgreSQL).
  - `increment()` and `decrement()` on a model dispatch `updating` and `updated`.
  - Two-factor counts each attempt in the cache, before it checks the code: on several servers, or on Vercel, the cache store must be shared (`database` or `redis`). Two-factor sign-in rehashes the password when your hashing settings changed, so with `auth.session` the user's other sessions end at their next sign-in after the change.
  - `serve()`, `vercel:build` and `oriel export` publish the same files from `public/`: no TypeScript files and no dotfiles, except `.well-known/` and `.nojekyll`.
  - Inner transactions started at once under one transaction run one after the other: one that waits for a sibling started beside it never finishes.
  - A chain's `catch` jobs and a batch's `then`, `catch` and `finally` go to the chain's or batch's connection and queue.
  - `where(column, 'like', …)` on PostgreSQL compares the column as text, as Laravel does.
  - Page prop types leave out a model's hidden columns.
  - `inertia:stop-ssr` exits 1 when no server is running, and `inertia:start-ssr` exits 1 when its server is killed by a signal.

  **Fixed**

  - Wrong two-factor codes can't be replayed or sent at once past `max_attempts`; the challenge route in the docs is throttled.
  - `auth.session` keeps the session that saved a new password on any instance of the user, and leaves `request().user()` alone when a partly loaded user is saved.
  - `TwoFactor.attempt()` rehashes passwords, as `Auth.attempt()` does.
  - A malformed or oversized API token id answers 401 on PostgreSQL, not 500.
  - `queue:work` starts when two app classes share a name; an app module that fails to load is skipped with a warning instead of stopping every dispatch.
  - On Bun, requests may take up to 255 seconds instead of being cut at 10.
  - Mail on port 465 uses TLS from the start, with no setting or with `MAIL_ENCRYPTION=tls`; new apps read `MAIL_ENCRYPTION`.
  - `schedule:work` stops cleanly on Ctrl-C and SIGTERM: no task starts after the signal, and running tasks give up their `withoutOverlapping()` locks.
  - `has()`, `whereHas()`, `doesntHave()`, `withCount()` and the other aggregates work on self-referencing relations.
  - Concurrent inner transactions no longer undo each other's work; `DB.usingConnection()` keeps to its own async context.
  - `paginate()` counts a query with a `having` on an aggregate alias; a global scope's `with()` eager-loads; a stored `.for()` factory makes a parent for each `create()`.
  - The database cache's `flush()` leaves another prefix's keys alone.
  - Scrambling renames the classes in Alpine's `:class`, `x-bind:class` and `x-transition` attributes, template literals included, and the production build lists the class names it can't rename: those sent as data from server code, in inline view scripts, or built around `${…}`.
  - The Live kit's user menu shows a new name as soon as the profile is saved.
  - A Live poll answered 401 reloads the page once, not in a loop.
  - Corrected docs: the provider count, `cache.headers`, the static export's redirects and 404 page; new: signed URLs, and an upgrade guide.

  **Upgrading**

  Follow [the upgrade guide](https://orieljs.vercel.app/docs/upgrade) from 0.1.0-alpha.14 to 0.1.0-alpha.15.

## 0.1.0-alpha.14

### Patch Changes

- Hardening: sessions, sign-in, the console, tests and packaging.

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

## 0.1.0-alpha.13

### Patch Changes

- Two-factor login, Vercel Blob and Cron, and Live on cached pages.

  **New**

  - Two-factor login. With `two_factor: { enabled: true }` in `config/auth.ts`, a correct password asks for a second factor: a 6-digit code sent by email (the default, nothing to set up), or one from an authenticator app the user sets up with a QR code, with one-time recovery codes. `TwoFactor.attempt()` takes the place of `Auth.attempt()` in your login controller, and `TwoFactor.verify()` completes the login on the challenge page, behind the `two-factor.challenge` middleware. `oriel two-factor:install` writes the migration for its four columns on `users`. The starter kits gain pages for it later. See https://orieljs.vercel.app/docs/two-factor.
  - A Vercel Blob disk. `Storage.disk('blob')` keeps files in a Vercel Blob store, so they outlive a Vercel function; Vercel sets `BLOB_READ_WRITE_TOKEN` when a store is connected to the project, and `BLOB_ROOT` keeps a preview's files apart. See "The Vercel Blob driver" in https://orieljs.vercel.app/docs/storage.
  - Scheduled tasks on Vercel. When your app schedules anything, `oriel vercel:build` adds a Vercel cron that calls the scheduler, daily at 03:00 UTC (`--cron=` sets another time on a paid plan). With `CRON_SECRET` set in the project, each call runs every task that fell due since the previous one, once. See "Scheduled tasks" in https://orieljs.vercel.app/docs/deployment.
  - Live components on cached pages. A page cached at a CDN without a session (`cache.headers`, with `StartSession` and `VerifyCsrfToken` left out) can carry Live components: before its first update, the client gets a session and its CSRF token from `/oriel/live/session`, once for the page. See "Pages cached without a session" in https://orieljs.vercel.app/docs/live.
  - `ConsoleKernel.bootstrap()` loads the app's commands and `routes/console.ts` once, outside the console too, and `Schedule.dueBetween(from, to)` lists the tasks due in an interval.

  **Upgrading**

  - Nothing is required. To use the new disk in an existing app, add it to `config/filesystems.ts`: `blob: { driver: 'vercel-blob', token: env('BLOB_READ_WRITE_TOKEN'), url: env('BLOB_URL'), root: env('BLOB_ROOT', '') }`.
  - A class of your own that implements the `ConsoleKernel` contract (a test fake) needs a `bootstrap()` method.

## 0.1.0-alpha.12

### Patch Changes

- Class name scrambling finds the classes your scripts build.

  **Fixed**

  - Class name scrambling no longer loses a class the build couldn't see. A class value is followed back to its strings in the same file: through a list joined by hand (`[wide ? 'window-wide' : 'window', className].filter(Boolean).join(' ')`), a value standing alone in a template (`` `card ${on ? 'active' : ''}` ``), a className callback (`({ isActive }) => …`), a helper function, a table of classes (`sizes[size]`, `variants.primary`), React's `useMemo`, Vue's `computed()` and `ref()`, Svelte's `$derived` and `$state`, Solid's `createMemo()`, and a variable named like `buttonClass` or `classes`. Before, such a class kept its name in the script while the CSS renamed it, and lost its styles. What the build still can't follow is listed with the pieces: a value made by code it can't see into (a function from another file given strings), and a string elsewhere that reads like the CSS's class names. The client build lists them once; the SSR build no longer repeats the list, since Oriel renames the classes in the HTML the server sends. See "Classes the build can't rename" in https://orieljs.vercel.app/docs/vite.

## 0.1.0-alpha.11

### Patch Changes

- Static export, Vercel, and scrambled class names.

  **New**

  - `oriel export` saves your app's pages as files any static host serves. It starts at `/` and the paths you list, follows the links it finds, and writes each page as `path.html` (or `path/index.html`), with `public/` and a `404.html`. It lists your redirects, stops on a page that fails, and never writes into a folder it didn't make. See https://orieljs.vercel.app/docs/export.
  - Your app runs live on Vercel. `oriel vercel:build` writes Vercel's build output: `public/` as static files, and your app as one Node function that boots once per instance, logs to stderr and trusts Vercel's proxy. Built assets are cached for a year, as `serve()` sends them. See "Deploying to Vercel" in https://orieljs.vercel.app/docs/deployment. `@orieljs/vercel` is a new package, and part of `@orieljs/framework`.
  - The `cache.headers` middleware, Laravel's `SetCacheHeaders`: `cache.headers:public;max_age=3600;s_maxage=86400;stale_while_revalidate=60;etag` sets `Cache-Control` on GET and HEAD responses, and `etag` answers 304 when the page hasn't changed. A response that sets a cookie is left alone, so a CDN never hands one visitor's cookies to the next.
  - Class name scrambling. With `obfuscate: true` in `oriel({ … })`, in `vite.config.ts`, a production build gives your classes short, meaningless names, in the CSS, in your scripts, and in the HTML Oriel sends, Live's updates included. Every new app has it on; `npm run dev` and your tests keep the names you wrote. A class built from pieces (`` `btn-${variant}` ``) can't be renamed: the build lists each one, and `obfuscate: { keep: [...] }` keeps names as they are. See "Class name scrambling" in https://orieljs.vercel.app/docs/vite. `@orieljs/obfuscate` is a new package.
  - `nodeRequestHandler(app)`, the Node `(req, res)` handler `serve()` uses, for a `node:http` server of your own.

  **Fixed**

  - `ValidationFactoryImpl.ruleNames()`, and so `oriel ide:info`, lists `bail`, `nullable` and `sometimes`, the flags the validator reads itself.
  - The OrielJS extension for VS Code finds Live components written with a mixin (`extends WithPagination(Component)`), from its next version.

  **Upgrading**

  - `tests/Feature/Boot.test.ts` counts the providers an app boots, and 0.1.0-alpha.11 adds one (`VercelServiceProvider`, for `oriel vercel:build`): change `toHaveLength(24)` to `toHaveLength(25)`.
  - To scramble an existing app's class names, add `obfuscate: true` to `oriel({ … })` in `vite.config.ts` and `/bootstrap/cache` to `.gitignore`, then build and read the list of names built from pieces.

## 0.1.0-alpha.10

### Patch Changes

- A fix for new apps.

  **Fixed**

  - A new app's own tests pass again. `tests/Feature/Boot.test.ts` counts the providers an app boots, and 0.1.0-alpha.9 added one (`IdeServiceProvider`, for `oriel ide:info`), so the count is now 24. In an app made with 0.1.0-alpha.9, change `toHaveLength(23)` to `toHaveLength(24)` in `tests/Feature/Boot.test.ts`.

## 0.1.0-alpha.9

### Patch Changes

- A new command for editors.

  **New**

  - `oriel ide:info` prints your app described as one line of JSON, for editors: the OrielJS extension for VS Code reads it to complete validation rules, `config()` keys, `env()` names, view names and Live's `o:` actions and properties. It lists the commands with their arguments and options, the routes (as `route:list --json`), the config keys with their types and the file each comes from, the names in `.env` and `.env.example`, the views, the Live components with their actions and public properties, the validation rules (`extend()`ed ones too) and the Inertia pages. Secret values stay out: no value from `.env`, no setting whose key looks secret (`key`, `secret`, `password`, `token`, …) and no URL with credentials in it. `--pretty` indents the JSON.
  - `describeComponent()` (Live), `pageNames()` (Inertia), `ValidationFactoryImpl.ruleNames()` and Live's `componentFiles()` are exported for tools.

## 0.1.0-alpha.8

### Patch Changes

- c5ca49a: A fix for new Live apps.

  **Fixed**

  - A new Live app's `npm run typecheck` passes again. Its `typecheck` runs `route:types`, which also writes `resources/js/oriel/routes.ts`, the route table of Inertia pages, and that file imports `@orieljs/inertia-client`, which a Live app doesn't install. The Live kit's `resources/js/tsconfig.json` now leaves out `oriel/`. In a Live app made with 0.1.0-alpha.7, add `"exclude": ["oriel"]` to `resources/js/tsconfig.json`.

## 0.1.0-alpha.7

### Minor Changes

- bb7cbab: Documentation at https://orieljs.vercel.app/docs, shipped in the package too, and a README for every package; validated data typed from the rules, typed route parameters and `o:` attributes; Laravel's full validation rule list, every scheduler frequency and its hooks, Laravel's notification mail, and the `Config` facade; Live file uploads, lazy components and Precognition; the Collection and Eloquent collection at Laravel's method set, relation aggregates, date wheres, `hashed`, `change()` and SQLite key rebuilds; `serve --watch`; a shutdown hook; and many fixes.

  **Breaking changes**

  - **`request().user()` now returns a promise: write `await request().user()`.** It finds the user through the request's guard (the default one, or the one named) the first time it is asked, as Laravel's `$request->user()` does, so it works without the `auth` middleware too; the user is the same instance for the rest of the request, `undefined` for a guest, and a route without a session never starts one. Code that reads it becomes `async`: a Live component's `mount()` or `render()`, a view component, a form request's `rules()` (which may now be async). An override of `ThrottleRequests.resolveRequestSignature()` or `EmailVerificationRequest.authorize()` returns a promise, an app's own `HttpRequest` double returns one from `user()`, and the session and token guards' `currentUser()` is gone (use `await request().user()`). As it no longer needs `auth`, the `throttle` middleware counts a signed-in user by their id on every route (a route without `auth` counted by IP). TypeScript flags `if (request().user())` but not `!request().user()` or `request().user() === undefined`: search for `request().user(` and await every call.
  - **Validated data is typed from the rules.** `FormRequest.validate<T>()` is gone: delete the type argument (`await StorePostRequest.validate()`) and write `rules()` without a return type and with `as const` (`return { title: 'required|string' } as const`). A `rules()` typed `Rules` gives `Record<string, unknown>`, and one without `as const` gives optional `unknown` fields. `request().validate({ … })` and Live's `this.validate({ … })` infer from the object you pass: delete their type arguments. A type argument is now the rules' type, so a leftover `validate<{ title: string }>(…)` still compiles, but its fields are `unknown`.
  - **`InferRuleType` and `InferValidatedType` describe what passes**, as `validated()` returns the input as sent: `integer` and `numeric` are `` number | `${number}` `` (use `Number()`), and `boolean` includes `0`, `1`, `'0'` and `'1'`; `:strict` gives `number` or `boolean`. `before`, `after`, `before_or_equal`, `after_or_equal` and `date_equals` are `string | number` (a timestamp passes), and `string` with `date`. Keys without `required` are optional, and so are keys with `sometimes` or an `exclude_if`, `exclude_unless`, `exclude_with` or `exclude_without` rule, even with `required`. Dotted and `*` keys nest; a `*` level whose parent has no `array` or `list` rule is typed `V[] | Record<string, V>`, since an object sent there stays an object. An `in:` list known only as `string` doesn't narrow the type.
  - **`in` and `Rule.in()` fail an array or an object unless the field has `array`**; with it, every item must be listed, as in Laravel. `not_in` is `in`'s exact negation, as in Laravel: an array on a field without `array` now passes `not_in`, so pair a blocklist `not_in` with `string`.
  - **`url` is stricter**, as Laravel's `Str::isUrl`: a value needs a listed scheme with `://` and a host, so `mailto:x`, `foo://x` and values with spaces now fail; `url:http,https` lists the schemes a field takes.
  - **`required` (and the other required rules) fails blank text and an empty object**, as in Laravel. A field that may be left blank drops `required` (with `nullable` where `null` must pass); trimming before validating is no longer needed.
  - **A scheduled closure, or a job whose handler, that returns `false` has failed**: `schedule:run` reports it and `onFailure()` hooks run. Return nothing from a closure that succeeded.
  - **Typed `o:` attributes in TSX:** an `o:` attribute that is neither a Live directive nor a DOM event is a type error (`o:clik`), directive values are checked (`o:model` takes a property name), and bare directives take `true`, `false` or a boolean expression. Spread an object for a custom event name (`{...{ 'o:saved': 'refresh' }}`). `HtmlAttributes` no longer has a string index signature, so `attrs[name] = value` with `name: string` no longer compiles.
  - **Typed route parameters:** once `oriel route:types` has run, `route()`, `redirect().route()` and Live's `this.redirectRoute()` check the route's parameters. A missing required parameter, a plain object, or an `unknown` value (`{ post: post.getKey() }`) is a type error: pass the model or a typed id. `redirectRoute()`'s options (`{ navigate }`) come after the parameters.
  - **Collections:** methods that return the same items (`filter()`, `sortBy()`, `where()`, …) are typed `this`, so a subclass keeps its class (a subclass overriding one must return `this`). Model queries and relations return an `EloquentCollection`, a `Collection` subclass: code typed `Collection<Post>` still compiles, and `toEqualTypeOf<Collection<Post>>()` type tests need `EloquentCollection<Post>`.
  - **SQLite migrations that run in a transaction (the default) run with foreign keys off and a `PRAGMA foreign_key_check` of the whole database before the commit** (SQLite's documented order for schema changes): a migration that leaves rows breaking a foreign key now fails and rolls back, and `ON DELETE`/`ON UPDATE` actions don't run inside it. Change the child rows first, or set `withinTransaction = false`, which runs the migration with foreign keys as configured. Dropping a foreign key by name on SQLite throws Laravel's "This database driver does not support dropping foreign keys by name.": pass the columns (`dropForeign(['user_id'])`).
  - **Contracts:** `Application` has `onShutdown()` and `shutdown()`; `ShouldQueue.uniqueId` may take arguments and return a number; `DatabaseManager` has `disconnectAll()`; `ScheduledEvent` has the new frequency helpers and the `before()`, `after()`, `then()`, `onSuccess()` and `onFailure()` hooks; `HttpRequest.validate()` is typed from its rules; `Session` has the store's `only()`, `except()`, `exists()`, `missing()`, `increment()`, `decrement()` and `remove()`; `MiddlewareConfigurator` has `redirectUsersTo()`, so `withMiddleware()` can set where the `guest` middleware sends signed-in users; `UploadedFile` has `hashName()`, `clientExtension()`, `text()` and `stream()` (Live's temporary uploads have them too); `ResponseFactory` has `view()` and `file()`; `RedirectResponse` has `header()`, and its `withErrors()` takes a `MessageBag`; `Redirector` has `guest()`, `refresh()`, `setIntendedUrl()` and `intended()`'s status; `Validator` has `fail()`, and `ValidationFactory.make()` returns a `Validator<R>` whose `validated()` is typed from the rules, as `request().validate()`'s is; `MessageBag` has `add()` (a Live component's `errors` and the session's error bags have it too); `LogManager` has `flush()`; `Session.flash()`'s value is optional (`true`, as the store's). An app's own implementation or test double of these contracts adds the new members.
  - **Generators:** a mailable from `make:mail` renders `mail.<name>` (was `<name>`), and `make:mail` writes that view. Existing mailables keep the view they name.

  **Changed**

  - A guard whose user provider has no `model` is still built: a guest is nobody, and the first lookup throws "…has no model" (it was thrown when the guard was built). `createUserProvider()` still throws at once.
  - Validation messages for `required_if`, `required_unless`, `required_with*`, `same`, `different`, `before`/`after` against a field, and `alpha_dash` read as Laravel 12's; a test that asserts the old text needs the new one.
  - `after` and `after_or_equal` pass, and `before`, `before_or_equal` and `date_equals` fail, when the other field is missing, `null` or not a date, as in Laravel: `after:start` passes when `start` is missing, so give `start` its own `required`.
  - `prohibited` is typed as what it lets through, `null | string | [] | Record<string, never>` (was `null | '' | []`): whitespace-only text and `{}` pass it, as in Laravel.
  - `timezone` takes a zone in its own case only (`Europe/London`, not `europe/london`), as PHP's strict match does.
  - The scheduler's helpers splice as Laravel's (`weekdays().daily()` is `0 0 * * 1-5`); `everyThirtyMinutes()` shows `*/30` and `weekends()` `6,0`.
  - `collection.when()` and `unless()` follow Laravel's Conditionable (a function condition is called with the collection; the callback receives the value; a default callback; a callback that returns nothing gives the collection back). `collection.slice()` with negative arguments matches PHP's `array_slice()`, and `collection.replace()` throws for a negative or fractional index.
  - `model.loadCount()` runs one query for all the models (and finds soft-deleted parents). The `hashed` cast refuses a value that isn't a string or a number.
  - On SQLite, changing a key on a table that other tables reference fails (and rolls back) when it would break them, as Postgres and MySQL refuse it: change or drop the child's foreign key first.
  - In one blueprint, `change()` runs after the added columns and before every other command (renames, indexes, drops): rename a column in its own `Schema.table()` before changing it.
  - `make:request` writes `rules()` with no return type and `as const`; `make:model -f`/`-a` declares the factory's type; `make:controller --model` names the action parameter `<model>Model` when the model's name is a reserved word (`Case` gives `caseModel`).
  - The Inertia middleware adds `X-Inertia` to `Vary` instead of replacing it.
  - `o:navigate` runs the new page's scripts; a new head script loads before the body swaps; `data-navigate-once` runs a body script once. A page a redirect takes to another origin, or whose tracked assets changed (`vite()`'s tags carry `data-navigate-track`, so a new build), loads in full, and a new build's copy of the Live client doesn't start beside the running one.
  - Live: `lazy` is reserved on `<Live>` and never passed as a mount parameter; a component's public method named `placeholder` can't be called from the browser; the morph keeps every file input's files, not only `o:model` ones; `o:` event directives hear the events that don't bubble (`o:play`, `o:toggle`, `o:close`, …).
  - A precognitive request whose action ends without validating answers 500 with the Precognition headers (a GET or HEAD answers 204); a redirect passes through.
  - `-once` is used up when its action runs: a dismissed `o:confirm`, or a wrong `o:confirm-prompt` answer, asks again on the next event (Livewire spends it either way).
  - `create-oriel-app`'s next steps list only the commands you run while working, as plain commands with no `#` comments (an interactive zsh passes them on as arguments), ending with `oriel serve --watch`; the SSR server step is gone (the SSR kits' READMEs explain it, for production after a build). The Vite dev server's own page also says `node oriel serve --watch`.
  - Starter kits (new apps): the welcome page's Documentation button, the sidebar's Documentation link and the dashboard's Read the docs button open https://orieljs.vercel.app/docs (they opened the framework's GitHub README).
  - Starter kits (new apps): the quiet text (`--faint`, placeholders, the breadcrumb separator, finished checklist steps), the welcome page's footer and step numbers, and the white label of `.btn-danger` (a deeper red) reach 4.5:1 in both themes; the welcome page keeps both themes in browsers without `light-dark()`; the System script and the welcome page's styles carry the request's CSP nonce (`vite().useCspNonce()`); "Copied" is announced in a polite live region; the READMEs run `node oriel serve --watch` while you work; a Yarn 2+ install's `.yarn/install-state.gz` is git-ignored; the API kit's `typecheck` generates the route types first; the kits' "Repository" and the welcome page's "Release notes" open npm's package page; new apps have `config/services.ts`, and their numeric settings (`SESSION_LIFETIME`, `BCRYPT_ROUNDS`, the ports, `REDIS_DB`, `LOG_DAILY_DAYS`) are wrapped in `Number()`, so `Config.integer()` reads them. Existing apps own their copies (the colours are three values in `resources/css/app.css`, and the welcome page's are in `resources/views/welcome.tsx`).

  **New**

  - **Docs:** https://orieljs.vercel.app/docs, written in the repository's `docs/`, type-checked in CI (`pnpm docs:check`) and shipped in `@orieljs/framework` (its `docs/` folder), so the pages match the installed version. Every package has a README with an example and a link to its page; `pnpm docs:check` checks their samples too.
  - **Validation:** Laravel 12's remaining rules (`after_or_equal`, `date_format`, `json`, `present`, `gt`/`gte`/`lt`/`lte`, `distinct`, `exclude_*`, `prohibited_*`, `missing_*`, `ip`, `timezone`, `decimal`, `list`, … 62 in all), `:strict` on `integer`, `numeric` and `boolean`, keys on `array`, `confirmed:field`, `url:http,https`, `uuid:4`; `Rule.enum()`, `notIn()`, `contains()`, `doesntContain()`, `requiredIf()`, `excludeIf()`, `prohibitedIf()`, `when()`, `unless()`, `array()`, `dimensions()`. Every rule types the validated data; add your own `Validator.extend()` rules' types by merging into `ValidationRuleTypes` (with `RuleTyping`). Also the types `TypedValidationRule`, `NumericValue`, `InValue` and `RuleParameterList`; `Rule.in()` is typed by its values, and `BuiltinRuleObject` takes its typing as a type argument.
  - **Types for routes and views:** `RouteParameter`, `RouteParameters` and `RouteArguments`; `LiveDirectives` and `LiveEvent`.
  - **Scheduler:** every frequency helper (`everyTenSeconds()`, `everyTenMinutes()`, `mondays()`, `at()`, `quarterly()`, `lastDayOfMonth()`, …), `unlessBetween()`, the `before()`, `after()`, `then()`, `onSuccess()` and `onFailure()` hooks, and `schedule:interrupt`.
  - **Notifications:** mail in Laravel's default template (header, button, subcopy, footer), in HTML and text; `MailMessage` `success()`, `error()`, `level()`, `lineIf()`, `linesIf()`, `replyTo()`, `attach()`, `attachData()`; without `subject()`, the subject is the class name in words.
  - **Config:** the `Config` facade, with `getMany()`, `prepend()` and the typed getters `string()`, `integer()`, `float()`, `boolean()`, `array()`.
  - **Database:** the Collection gains Laravel's list methods (98, from `after()` to `zip()`) with `ItemNotFoundError` and `MultipleItemsFoundError`; `whereDate()`, `whereTime()`, `whereDay()`, `whereMonth()`, `whereYear()` and their `or` forms on every driver; the `hashed` cast (hashed when the model is saved); the Eloquent collection (`find()`, `load()`, `loadMissing()`, `loadCount()`, `modelKeys()`, `fresh()`, `toQuery()`, …) through `Model.newCollection()`; `withSum()`, `withAvg()`, `withMin()`, `withMax()`, `withExists()`, `withAggregate()`, `withCasts()`, `mergeCasts()` and the `load…()` forms; `Schema.getIndexes()`, `getIndexListing()`, `hasIndex()`, `getForeignKeys()`; `->change()` on every driver; on SQLite, adding or dropping a foreign or primary key rebuilds the table, so `dropConstrainedForeignId()` and `migrate:rollback` work. Outside production (while developing and in tests), reading `post.author.name` (the relation method's name) warns with how to read the relation (`Model.warnOnRelationPropertyAccess(false)` in a service provider's `boot()` turns it off); `Model.warnOnRelationPropertyAccess(false)` turns it off.
  - **Live:** file uploads (Livewire 3's): `WithFileUploads`, `o:model` on file inputs, `TemporaryUploadedFile` with `temporaryUrl()` previews, the `live.upload-file` and `live.preview-file` routes, the `live.temporary_file_upload.*` settings, the client's `upload()`, `uploadMultiple()`, `removeUpload()`, `cancelUpload()` and `live-upload-*` events, and `Live.test().set(name, file | file[])`, which uploads the files as the browser would. Lazy components: `<Live lazy />`, `lazy="on-load"`, `static lazy`, `placeholder()`, the `live.lazy_placeholder` view.
  - **Precognition:** the `precognitive` middleware (`HandlePrecognitiveRequests`) and `isPrecognitive()`: the React, Vue and Svelte adapters' `useForm().validate()` and `<Form>` validation now work. Validate first in a precognitive action.
  - **Adapters:** Solid's `InfiniteScroll`, `Form`, `usePoll`, `usePrefetch`, `useRemember`; Angular's `o-infinite-scroll`, `form[oForm]`, `usePoll`, `usePrefetch`, `useRemember` and `o-head`.
  - **Console and HTTP:** `oriel serve --watch` restarts the development server when the app's code, configuration, routes, views, translations, `package.json`, `tsconfig.json` or `.env` change, on Node and Bun, on the same port: an edited `.env` applies, a file that breaks the server is reported and the next save starts it again, and Ctrl+C stops both processes. `make:controller --model`, `--requests`, `--invokable`; `make:model -a`, `-r`, `-R`, `--api`, `--policy` (so `-mcr` and `-a` work as in Laravel); `make:policy --model`.
  - **Shutdown:** `app.onShutdown(callback)` and `app.shutdown()`; the `oriel` CLI after its command and the server on SIGTERM/SIGINT close the database pools and Redis clients and write out the log files; a script can end with `await app.shutdown()`. `CacheManager.disconnectAll()`.

  **Fixed**

  - A rule object's `fail()` message has `:attribute` replaced (with the custom attribute names), as Laravel's are.
  - In tests, `flushSession()` empties the stored session, so the next request starts with none (a signed-in user is signed out), and `withSession()` after a request sets its keys over what the stored session holds, as in Laravel. Before, both changed only the test's copy, which the stored session overrode.
  - An error with its own headers no longer answers 500 when the rendered response's headers can't change (a `fetch()` or `Response.redirect()` response): the headers go on a copy of the response.
  - `make:controller PhotoController --resource` names the actions' parameter `photo`, as `make:controller Photo` does (was `photoController`).
  - `make:mail` writes the view its mailable renders (`resources/views/mail/<name>.tsx`; `--view` picks another), so the first send no longer fails.
  - `uniqueId()` (with `uniqueFor`, `uniqueUntilProcessing`, `uniqueVia()`) applies to queued mailables, notifications and listeners: a duplicate isn't queued while the first is pending. A mail is a duplicate for the same recipients given with `Mail.to()`, `cc()` and `bcc()`, a notification for the same notifiable and channel, and a listener's `uniqueId()` receives the event (Laravel 13). A unique mailable, notification or listener takes a cache lock when it is sent, so it needs a working lock store (the default cache).
  - A factory's `has()` and `for()` take a counted or typed factory (`User.factory().has(Post.factory().count(3))` didn't type-check for a model whose `factory()` is declared with `HasFactory`).
  - Every package ships `TRADEMARKS.md` beside `LICENSE` and `NOTICE`, and its README names the file instead of linking it.
  - A Live property holding an Eloquent collection stays one between requests, empty or not; `Rule.excludeIf()` types its key as optional, as `exclude_if` does; `uuid:4` (any numbered version) checks the RFC variant, as Laravel does; `Rule.password()`'s messages use custom attribute names; a message bag keeps to its own keys (a field named `toString` is a field like any other).
  - `make:model blog-post -r` (`-c`, `-a`, `--api`, `--policy`) makes its generators for the class name, and fails when one fails; `make:notification`'s mail button links to a full URL (`url('/')`).
  - A batched job's `delay` is honoured. `queue:work` keeps running when the cache can't be read in its restart check (the error is reported once).
  - The S3 disk's `url()` encodes the key and uses the disk's region (`https://<bucket>.s3.<region>.amazonaws.com`, was `s3.amazonaws.com`). Keys are also encoded on a configured `url`, and a leading `/` is kept on the SDK form, as the SDK does.
  - Validation: `uuid` accepts every UUID version (a `HasUuids` model's v7 id failed it); `url` follows Laravel's `Str::isUrl`, so it needs a listed scheme with `://` and a host, and `javascript:` URLs, spaces, quotes, bad `%` escapes and unlisted schemes such as `foo://` fail (`url:http,https` sets the list); `between()` reads `'9:00'`; `not_regex` is registered; a `*` stays in a field's display name; the `decimal`, `email`, `password` mixed-case, `multiple_of`, `distinct`, `in_array` and exclusion checks run in linear time on large input.
  - `create-oriel-app` with Yarn 2 or later: the first install no longer fails under `CI=1` ("The lockfile would have been created by this install, which is explicitly forbidden"), and the app's `package.json` names its Yarn (`packageManager`), so corepack and the app's CI use that Yarn instead of Yarn 1. `yarn create oriel-app` with Yarn 2 or later works: Yarn unpacks the installer, which failed copying its kit out of Yarn's zip cache (`ENOTDIR`). The starter kits are now tested end to end with Yarn 1, Yarn 4 and Bun as the package manager too.
  - The error pages and JSON error messages name every standard 4xx and 5xx status, in Symfony's words where Laravel has none of its own (`418 | I'm a teapot`, was `Error`), and `install:api` no longer asks you to migrate a table it didn't add.

## 0.1.0-alpha.6

### Minor Changes

- 5e79491: Fixes from building the blog: a malformed UUID is a 404, queued models keep their relations, `chaperone()`, route constraints, time travel in tests, one `Collection` and typed facades in the published types, `Mail.sendNow()`, `queue:listen`, and console commands keep their log lines; Live asks before an action with `o:confirm`; the starter kits are redesigned, in light and dark.

  **Breaking changes**

  - **`make:command` names the class as given**, as Laravel's: `make:command SendEmails` writes `SendEmails` (no `Command` suffix), and the default signature is `app:` plus the kebab-cased class name, so `make:command ImportFeedCommand` gets `app:import-feed-command`. Existing command files are left alone; for alpha.5's name and signature, run `make:command SendEmailsCommand --command=app:send-emails` (what `make:command SendEmails` wrote before).
  - **`request().string()` returns a `Stringable`**, as Laravel's; use `.toString()` (or a template literal) where a plain string is needed. `request().str()` is its short name. `request()` is typed as the concrete `IncomingRequest`.
  - **`Str.slug()` transliterates to ASCII** as Laravel's does (`Straße` → `strasse`, `Ελληνικά` → `ellinika`, `@` → `at`), drops punctuation (`foo.bar` → `foobar`, was `foo-bar`) and takes Laravel's `language` and `dictionary` arguments. Titles with such characters slug differently from alpha.5, so code that re-slugs on update changes those URLs.
  - **The default session cookie name and cache prefix change for some app names.** New apps' `config/session.ts` and `config/cache.ts` build them with `Str.slug(APP_NAME, '_')`, so an app name with punctuation or non-ASCII letters gets a new value ("Joe's Blog": `joe_s_blog_session` becomes `joes_blog_session`). On upgrade every user is logged out once and the old cache keys are left behind, unless you first pin `SESSION_COOKIE` and `CACHE_PREFIX` to the old values in `.env`.
  - **A notification's queued mailable is sent by the notification's job.** A `ShouldQueue` mailable returned from `toMail()` is no longer queued a second time; under `Mail.fake()` it is recorded as sent, not queued, so a test that used `Mail.assertQueued()` for it now uses `Mail.assertSent()`.
  - **`MailManager.sendNow()` takes the mailable only** (it is now `Mail.sendNow()`); the queued job's own delivery goes through the internal `QueuedMailSender` token.
  - **Types:** `QueueCommandContext.app` needs `basePath()` too (for code that runs the queue commands itself). The `Mailer` and `PendingMail` contracts gain `sendNow()`, and `ScheduledEvent` gains `command`, `preventsOverlapping`, `expiresAt`, `getSummaryForDisplay()` and `mutexName()`, so an app's own implementation or test double of these contracts must add them. A paginator's `through()` returns the paginator of the callback's result type instead of `this`, so code that kept the old item type after `through()` no longer type-checks.

  **Changed**

  - `queue:work --memory` defaults to 512 (MB of V8 heap in use) instead of 128: a Node app on tsx holds about 115 MB at idle, so the worker stopped with exit code 12 after its first job.
  - `DatabaseNotification` uses `HasUuids`: one created through the model without an id gets a version 7 UUID (the database channel still writes its own).
  - `ScheduledEventImpl.getSummary()` falls back to the command, then `'Closure'` (was `'(closure)'`).
  - The kits' stylesheet: `text-body` is now a colour utility (the body text colour), not a font size; `.btn-secondary` and `.input` look different. This matters only for an app that copies the new stylesheet onto its alpha.5 pages; the old class names stay, and `--text-subheading` and `--container-page` keep their values.

  **New**

  - **Queue and console:** `queue:listen` runs every job in a fresh `queue:work --once` process, so code changes apply without a restart; `--stop-when-empty` ends it once the queue holds no jobs (delayed and reserved jobs count). A scheduled event's `command`, `preventsOverlapping`, `expiresAt`, `mutexName()` and `getSummaryForDisplay()`, and `schedule:clear-cache`. `LogManager.flush()` and `PinoLogger.flush()`.
  - **Mail:** `Mail.sendNow()`, `Mail.mailer(name).sendNow()` and `Mail.to(…).sendNow()` send at once, even a `ShouldQueue` mailable.
  - **Models:** `HasUuids` and `HasUlids`; `chaperone()` (and `inverse()`) on `hasMany`, `hasOne`, `morphMany` and `morphOne`, so each child has its parent without a query; `toArray()` stops at a cycle. `migrate:fresh` and `migrate:refresh` write the model types, as `migrate` does.
  - **Routes:** `whereUuid()`, `whereUlid()`, `whereNumber()`, `whereAlpha()`, `whereAlphaNumeric()` and `whereIn()` (an empty list throws `Routing requirement for "<name>" cannot be empty.`).
  - **Strings:** `Str.uuid7()`, `Str.ulid()`, `Str.isUuid()`, `Str.isUlid()`, `Str.ascii()`, `Str.of()` and `Stringable`. `Str.uuid7()` and `Str.ulid()` throw a `TypeError` for an invalid date or one outside 1970-01-01 to 10889-08-02.
  - **Tests:** `travelTo()`, `travel(n).minutes()` (and Laravel's other units), `travelBack()`, `freezeTime()` and `freezeSecond()`, on the test case and as functions from `@orieljs/framework/testing`; `Event.fake().assertListening(event, listener)`; `make:listener --queued`.
  - **Live:** `o:confirm="Delete this tag?"` asks with the browser's dialog before an action runs, as Livewire's `wire:confirm`; `o:confirm-prompt="Type DELETE to confirm|DELETE"` (`o:confirm.prompt` in plain HTML) runs it only when the exact text is typed. `o:announce` on a status region announces a message again when an action brings the same one. `this.$action(this.save, id)` writes an `o:` action typed against the method. `assertSeeText()` and `assertDontSeeText()` on `Live.test()`.
  - **Starter kits:** light and dark themes and Settings → Appearance (Light, Dark, System); the choice is a cookie the server reads, so pages render in the right theme from the first paint, new apps start on System, and a choice made in another tab follows. Guest pages are a glass card on a night sky (a lavender dawn in light); signed-in pages have a sidebar and a top bar with the theme switch and a user menu (Log out moved there); Settings has Profile, Password and Appearance tabs. In the local environment the dashboard shows Getting started and the app's details. The welcome page is redesigned and shows the app's Oriel version, runtime and environment. The login page says "New here? Create an account" and the register page "Already registered? Log in". The Live kit asks before deleting an account and announces a repeated "Saved". (New apps only: existing apps own their pages.)

  **Fixed**

  - A console command that logs and then exits keeps its log lines: `runConsoleAndExit()` writes out and closes the log files first. Such a command no longer exits with code 1 on Bun, and pino's "sonic boom is not ready yet" is gone.
  - A queued model comes back with the relations it had loaded, from the connection it was read from, as Laravel's `SerializesModels`.
  - A malformed UUID or ULID is a 404 without a database query, in route model binding and in `find()`/`findMany()`/`findOrFail()` on `HasUuids`/`HasUlids` models and database notifications (on Postgres it was a 500).
  - The published types have one `Collection`, the one queries return, and type `Mail`, `Queue`, `Bus`, `Event` and `Storage` as their managers.
  - `LinkProps.preserveScroll` and `preserveState` take Inertia's options (a boolean, `'errors'` or a function of the page); Angular's `oLink` passes a function on instead of turning it into `true`.

## 0.1.0-alpha.5

### Minor Changes

- Stored notifications become a relation, `ShouldQueue` works at run time, uploads are checked and stored by what their bytes show, controllers get `authorize()` and users `can()`, Live re-checks `can` on every update and paginates, `/up` runs health checks, and `npm create @orieljs` creates an app.

  **Breaking changes**

  - **Notifications are a relation.** Stored notifications are a relation over the new `DatabaseNotification` model. `user.notifications()`, `unreadNotifications()` and `readNotifications()` return queries, not arrays: `await user.notifications().get()`, `.paginate()`, `.count()`, `.update({ read_at: new Date() })`. The fields are snake_case (`readAt` → `read_at`, `createdAt` → `created_at`, `updatedAt` → `updated_at`). `markAsRead()` and `markAsUnread()` are on the model and on the collection. `fetchNotifications` and the `DatabaseNotificationRecord` type are removed.
  - **`Notifiable` needs a model.** `Notifiable` (from `@orieljs/framework`) now needs a model base class. A notifiable that isn't a model uses `RoutesNotifications`, or `Notification.route()`. `@orieljs/notifications` exports `RoutesNotifications` instead of `Notifiable`, and no longer exports `fetchNotifications`, `DatabaseNotificationRecord` or `parseStoredDate`.
  - **Where notifications are stored.** The database channel now writes on the model's own connection, and stores `notifiable_type` as the model's morph class (its morph map alias). Under alpha.4, every row went to the default connection with the class name. So a model with its own connection, or one under a morph map, won't see its old rows until they are moved or re-keyed: `update notifications set notifiable_type = '<alias>' where notifiable_type = '<Class>'`.
  - **`FakeFile` contents (tests).**
    - `FakeFile.create()` files start with their type's leading bytes and are never empty: the smallest is 1 byte, an SVG fake 42 bytes and an XML fake 22.
    - Names ending in bmp, avif, xml, htm, md, tsv and text get typed contents. `mimes` judges formats with no leading bytes (docx, zip, …) by the name.
    - `FakeFile.image()` writes the format its name asks for (a `.jpg` fake is a real JPEG; `.avif` gives a JPEG).
  - **How uploads are named.**
    - An uploaded file's `extension()`, `hashName()` and `store()` name follow the type read from its bytes, not the type the browser sent. A PNG sent as `text/html` is stored as `.png`.
    - Text with no plain extension (`README`) is stored as `.txt`.
    - Unknown bytes are stored with no extension when their claim names a type a browser renders or runs (html, svg, xml, js, rss, atom, mathml, …), or when the claim is not a plain extension.
    - A `FormUploadedFile` built with `new` keeps a client-based extension only when it is plain.
  - **The type a disk records for an upload.**
    - The S3 disk's `putFile()` and `putFileAs()` send the upload's own type (from its `extension()`) as the Content-Type. They never send the client's MIME type or the stored name's type. An upload of no known type is sent with none, so it is served as binary.
    - S3's `put()` sends the path's type when no `mimeType` is given.
    - `Storage.fake()` records types the same way, so its `mimeType()` no longer returns the client's type.
  - **`image` reads the file.** It accepts JPEG, PNG, GIF, WebP, AVIF and BMP by their bytes. SVG is rejected unless the rule is written `image:allow_svg`. The client's MIME type and file name no longer count.
  - **`mimes` uses the detected type.** A PNG named `photo.jpg` fails `mimes:jpg`. Formats Oriel can't read by their bytes are still judged by the file's extension, so text named `.docx` passes `mimes:docx`. UTF-16 text reads as unknown bytes and fails `mimes:txt` and `mimes:csv`. A Markdown file that starts with `<!--` reads as HTML.
  - **`ShouldQueue` needs the marker.** A class must declare `readonly shouldQueue = true`. Every class that has it is queued: jobs, listeners, mailables, notifications and scheduled jobs. `Queueable` jobs already have it. `make:notification` and `make:mail` now generate queued classes, so run `node oriel queue:work`.
  - **Paginator labels.** The length-aware paginator's link labels are plain text, `« Previous` and `Next »`, instead of the `&laquo; Previous` and `Next &raquo;` entities.
  - **`when()` with a function.** The query builder's `when()` (and the new `unless()`) now call a function value with the query and use the result as the condition. Alpha.4 passed the function itself as the value. Truthiness is JavaScript's, so `'0'` and `[]` are truthy.
  - **Live re-checks `can`.** Each Live update re-runs the page route's `can:` middleware (Livewire's persistent middleware), with the route's parameters bound again. `PERSISTENT_MIDDLEWARE` and `live.persistent_middleware` now include `can`.
    - A user who lost the ability gets 403.
    - On a page behind persistent middleware, a model deleted since the page rendered gets 404.
    - Both happen before the component hydrates or any action runs, and `auth`/`guest` run before the others.
    - An app that set `live.persistent_middleware` itself must add `'can'` to get the check.
  - **Live flashes.** A flash set during a Live action shows in that response only, unless the action redirects or navigates. `Live.test()` behaves the same.
  - **`/up` and health checks.** `/up` dispatches `DiagnosingHealth`, and answers 500 "Application experiencing problems" when a listener throws. The exception is reported, and in debug mode the error page shows it. The page is restyled, shows the response time, and is titled with the app's name.

  **New**

  - **Authorization:** `user.can()`, `cannot()`, `cant()` and `canAny()` through `Authorizable` (the kits' `User` uses it). `this.authorize()` and `authorizeForUser()` in controllers that extend the framework's `Controller` (the kits' `Controller` does).
  - **Notifications:** `DatabaseNotification`, `DatabaseNotificationCollection` and `HasDatabaseNotifications` in `@orieljs/database`. Use `unreadNotifications()` rather than `notifications().unread()`, which works but doesn't type-check yet.
  - **Queries and models:** `unless()`, plus `whereLike()`, `orWhereLike()`, `whereNotLike()` and `orWhereNotLike()`, which are case-insensitive by default. Models get static `when()`, `unless()`, `whereLike()` and `whereNotLike()`.
  - **Validation:** the `mimetypes`, `extensions` and `dimensions` rules.
    - `mimetypes` matches the type read from the bytes. Its `image/*` wildcard includes SVG, so use `image` for photos.
    - Types Oriel doesn't detect (video, audio, Office, zip) read as `application/octet-stream` for `mimetypes`; use `mimes` for those.
  - **Live pagination:** `WithPagination` and `<Pagination>`. `paginate()` in a WithPagination component uses the component's page, with links on the page's URL. That covers its `render()`, actions, `mount()`, and any computed getter they read.
  - **Routing:** `BaseRouter.substituteBindings(route, values, container)`. `usePaginationResolvers()` asks a bound `PaginationState` first.
  - **`@orieljs/create`:** `npm create @orieljs` runs `create-oriel-app` at the same version.
  - **Starter kits** (apps generated from alpha.5):
    - status messages in live regions;
    - field errors tied to their inputs with `aria-invalid` and `aria-describedby`;
    - the Settings section marked `aria-current="true"`;
    - the first field focused after a client-side visit (Vue, Solid, Angular);
    - tabs titled "Page – App name" from `VITE_APP_NAME`, with Angular's `createInertiaApp({ title })`.

  **Fixes**

  - Generated Angular apps install with npm; they failed with ERESOLVE. They use `@angular/build` 21.2.26, which clears the piscina advisory (GHSA-67c8-pqhq-4rmx) that npm reported right after `create`.
  - The local and S3 disks know more file types: Office, OpenDocument, 7z, rar, epub, rtf, TIFF, HEIC, more audio and video formats, otf and wasm.
  - `typesPlugin` writes the page and route types once under `vite build --app`.
  - A Solid `Link` renders its class without a trailing space.

## 0.1.0-alpha.4

### Minor Changes

- Add `create-oriel-app` and the starter kits: React, Vue, Svelte, Solid, Angular and Live, each with registration, login, email verification, password reset and profile settings, styled with Tailwind CSS, plus an API-only kit with token authentication. The application skeleton now ships inside `create-oriel-app`. The framework adds signed URLs and the `signed` middleware, rate limiting with the `throttle` middleware, several route files per group, `middleware()` with arrays, JSON error responses for requests that expect JSON, and `HttpRequest.content()`. `isCurrentRoute()` and `currentRoute()` now answer during server-side rendering.

## 0.1.0-alpha.3

### Minor Changes

- Add Live, server-driven components in the style of Livewire (`@orieljs/live`, bundled into `@orieljs/framework`, and the browser runtime `@orieljs/live-client`), and the Inertia adapters for React, Vue, Svelte, Solid and Angular (`@orieljs/inertia-react`, `-vue`, `-svelte`, `-solid`, `-angular`). `Component` from `@orieljs/framework` is now Live's base class; the view function-component type is `ViewComponent`. Route actions accept invokable classes, and `decorators()` from `@orieljs/vite` runs TC39 decorators under Vitest.

## 0.1.0-alpha.2

### Minor Changes

- Add Inertia: server-side responses, shared and deferred props, SSR, the Inertia test assertions and route and page types. Add `@orieljs/vite`, the Vite plugin, and `@orieljs/inertia-client`, the shared client API for the framework adapters. `serve()` now serves files from `public/`.

## 0.1.0-alpha.1

### Minor Changes

- Add routing, HTTP, console, database, validation, auth and sessions, queues and jobs, mail and notifications, cache, events, filesystem and logging, views and testing helpers.
