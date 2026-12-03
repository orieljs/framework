---
"@orieljs/framework": patch
---

The first beta: the fixes from an audit of the whole framework, `oriel serve --workers`, and SQLite in WAL mode by default.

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
