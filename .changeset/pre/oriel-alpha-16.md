---
"@orieljs/framework": patch
---

The beta's backlog: CORS, rate limiters, maintenance mode, API resources, two-factor in the kits, typed model writes and more.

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
