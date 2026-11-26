# Upgrade guide

Oriel is in alpha, so a release can change something your app relies on. Each release's breaking changes are listed
below, newest first, each with what to do about it.

## Moving to a new version

A new app takes each Oriel package at the exact version of the installer that made it, so a later release changes
nothing in your app until you move to it. To move, set every `@orieljs/*` package in your `package.json` to the same
new version, exactly:

```sh
npm install --save-exact @orieljs/framework@0.1.0-alpha.15 @orieljs/vite@0.1.0-alpha.15
```

List your kit's own packages in the same command: `@orieljs/inertia-client` and your framework's adapter
(`@orieljs/inertia-react`, `-vue`, `-svelte`, `-solid` or `-angular`), or `@orieljs/live-client`. With the other
package managers, `-E` pins the version the same way: `pnpm add -E …`, `yarn add -E …`, `bun add -E …`. Then run your
migrations and work through the sections below, from the version you had to the one you moved to:

```sh
node oriel migrate
```

An app made before 0.1.0-alpha.15 has `^` ranges, which take a later release by themselves the next time the
dependencies are installed without a lockfile. Pinning its packages as above stops that.

## 0.1.0-alpha.16

- **A route middleware that returns nothing is an error**, as a global one is: a 500, "Middleware must return a
  Response.", not an empty 204. Return what `next(request)` gives.
- **`throttle` runs before route model binding**, as Laravel's: a throttled request no longer looks its model up, and a
  request for a missing model counts toward the limit.
- **`api/*` routes send CORS headers**, as in Laravel 11: a browser app on another origin can call them (no cookies or
  credentials), and a preflight `OPTIONS` there answers 204. `node oriel install:api` writes `config/cors.ts` to change
  it; `paths: []` or `middleware.remove(HandleCors)` turns it off. An app with its own CORS middleware keeps one of the
  two.
- **Form fields and query keys nested deeper than 64 brackets answer 400**, as PHP stops at 64.
- **`serve()` reads `HOST`** (then `SERVER_HOST`) when it's given no `hostname`, and so does `node oriel serve` without
  `--host`. If your server's environment sets `HOST` to something else, pass `hostname`. Node's keep-alive is now 65
  seconds, past common load balancers' 60.
- **Every command takes Laravel's global options**: `-n`, `-q`, `-v`, `-V` and `--env`. A command that declares one of
  those names keeps it, but `--env=<e>` also runs the app under that environment, loading `.env.<e>`: rename a
  command's own `--env` option if it means something else.
- **`oriel serve` boots your app as `public/index.ts` does**: `runningInConsole()` is false, so factories,
  `app/Console/Commands` and `routes/console.ts` aren't loaded in the server. Code that relied on them there imports
  what it needs.
- **`make:policy` without `--model` writes an empty policy**, not one whose methods allow everything. Policies you
  already have are unchanged.
- **`@orieljs/framework` no longer exports Oriel's internal helpers**, none of them meant for apps: from routing,
  `orderForBindings`, `substituteBindings`, `dispatchRoute`, `mergeGroup`, `renderError`, `resolveMiddleware`,
  `runMiddleware`, `resourceRoutes`, `compareRoutes`, `normalizePath`, `normalizeUri`, `parseParameters`, `toResponse`
  and `healthResponse`; from the HTTP layer, `currentRequest`, `optionalCookieJar`, `optionalSession`, `requestScope`,
  `clientAddress`, `setClientAddress`, `ipMatches`, `fromEntries`, `isBlank`, `mergeRecursive`, `normalizeLists`,
  `parseBracketKey`, `sanitize`, `transformLeaves`, `extensionFromMime`, `exceedsJsonDepth`,
  `applyMiddlewareCallbacks`, `applyExceptionCallbacks`, `statusFor`, `summarizeValidation`, `debugPage`, `escapeHtml`,
  `minimalPage`, `stackFrames`, `statusText`, `bunRuntime`, `serveBun`, `serveNode`, `toWebRequest`, `writeResponse`,
  `detectRuntime`, `servePublicFile`, `addApiRouting`, `API_ROUTES_STUB`, `filterRouteList`, `formatRouteList`,
  `registerHttpCommands` and `routeListRows`; from the console, `suggest`, `parseArgv`, `parseSignature`,
  `resolveArguments`, `resolveOptions` and `validateRequiredArguments`; their types; and the old `ClosureKernel`. If
  you used one, copy it into your app.
- **A queue connection's `after_commit: true` now holds jobs dispatched inside a database transaction until it
  commits**, a `DB.transaction()` or one `DB.beginTransaction()` opened, and drops them if it rolls back, as
  Laravel's; it was ignored. The transaction `RefreshDatabase` opens around a test holds none. Queued listeners, mail and notifications
  wait too. Inside the transaction, such a dispatch resolves with an empty job ID. A new app's connections have it off.
- **A route parameter whose `where()` pattern takes slashes keeps them in `route()`'s URLs**, as Laravel's:
  `{path}` with `.*` gives `/docs/guides/intro.md`, not `/docs/guides%2Fintro.md`. Each segment is still encoded.
- **`alpha`, `alpha_num` and `alpha_dash` accept letters of every script**, as Laravel's: `José` and `中文` pass
  `alpha` now. Write `alpha:ascii` (or `alpha_num:ascii`, `alpha_dash:ascii`) to keep accepting only ASCII.
- **A form request's `prepareForValidation()`, `after()` and `stopOnFirstFailure` are used**, as Laravel's: if one of
  yours has a member of those names for something else, rename it. A test fake of `ValidationFactory` must return a
  `Validator` with `safe()` and `stopOnFirstFailure()`.
- **The queue dispatches Laravel's job events**: `JobQueued`, `JobProcessing`, `JobProcessed` and `JobFailed`.
  `Event.fake()` with no list records them too, so a test that queues or runs a job and then calls
  `assertNothingDispatched()` fails: give `Event.fake()` the events the test is about.
- **Mail and notifications dispatch Laravel's events too**: `MessageSending` and `MessageSent`, and
  `NotificationSending`, `NotificationSent` and `NotificationFailed`. A `MessageSending` listener that returns `false`
  stops the message, so `sendNow()` may resolve `undefined`: `MailerImpl.sendNow()` is typed that way now, as the
  `Mailer` contract already was.
- **The scheduler dispatches Laravel's task events**: `ScheduledTaskStarting`, `ScheduledTaskFinished`,
  `ScheduledTaskFailed` and `ScheduledTaskSkipped`, so `Event.fake()` with no list records them as well.
- **On Vercel, work after the response goes to Vercel's `waitUntil()`**: `dispatchAfterResponse()` jobs, terminable
  middleware and `terminating()` callbacks run once the function has answered, within its time limit.
- **`ioredis` and `nodemailer` no longer come with Oriel.** Install `ioredis` if your app uses a Redis cache store,
  session driver or queue connection (`npm install ioredis`), and `nodemailer` for the `smtp` mailer in an app made
  before 0.1.0-alpha.16 (`npm install nodemailer`; new apps list it). Each is loaded the first time it's needed, and
  an app without it gets an error naming the package to install. `makeRedisClient()`, from the cache, queue and
  session packages, now returns a promise, and `RedisRepository` takes only its store.
- **Seven contracts gained members**: `DatabaseConnection` has `afterCommit()`; `QueueManager` `before()`, `after()`
  and `failing()`; `RateLimiter` `for()`, `limiter()` and `attempt()`; `HttpRequest` `safe()`;
  `MiddlewareConfigurator` `remove()`, `trimStrings()`, `convertEmptyStringsToNull()`, `trustHosts()` and
  `preventRequestsDuringMaintenance()`; `Application` `maintenanceMode()` and `isDownForMaintenance()`; and
  `Validator` `safe()` and `stopOnFirstFailure()`. A test double of one in your app must add them; TypeScript lists
  what's missing.
- **Some classes' signatures changed**: `SessionManager.redis()` returns a promise; `RedisStore` takes a client, a
  connection or a function that makes one; `RedisSessionHandler` takes a function that makes its client;
  `ThrottleRequests.handle()` takes its parameters as a rest; `MailManager.sendNow()` and `PendingMail.sendNow()`
  resolve `SentMessage | undefined`; and the auth mixin no longer declares `getKey()`, so a model's own is used. A
  subclass or a test stub of one takes the new shape.
- **The Live client reloads the page when an update answers 423**, as it does on 401: that is `password.confirm`'s
  answer once a confirmation runs out. An action of yours that answers 423 for its own reason gets a reload.
- **A new app's `User` casts `password` as `hashed`.** To do the same in yours, add `password: 'hashed'` to the
  model's `casts`: your `Hash.make()` calls keep working, as a hash is kept as it is.
- **An eager-load `limit()` on a `hasManyThrough` applies to each model too**, as on the other relations: each country
  gets its own latest post, not one post for all the countries together.
- **Factory results with a count, `createMany()`, a relation's `createMany()` and an Eloquent paginator's
  `getCollection()` are Eloquent collections**, as Laravel's. A relation's `createMany()` returned an array: use
  `.all()`, `.first()` or `.count()` on it. On these, `only()`, `except()`, `unique()`, `diff()` and `contains(key)`
  compare models by key.
- **`find()` and `findOrFail()` given a key typed `unknown` return a model or a collection**, as they do when the
  key is an array when the request runs (`?id[]=1`): pass `String(id)`, or check the result. A model's `getKey()` is
  now typed as a string, a number or a bigint (or nothing before the model is saved), so `find(model.getKey())`
  still gives a model.
- **With `types/models.d.ts`, model writes are checked**: `create()`, `make()`, `fill()`, `forceFill()`, `update()`,
  `forceCreate()`, `firstOrNew()`, `firstOrCreate()` and `updateOrCreate()` refuse a key that isn't a column (or a set
  mutator's) and a value of the wrong type. Fix the key; keys known only at run time go in a `Record<string, unknown>`.
  A validated field that isn't a column, which `fill()` would drop, is refused too: leave it out by name,
  `const { tags, ...attributes } = validated`. Run `node oriel model:types` again: the file now gives each model a
  `$self`, so its own methods' `this.update()` and `this.load()` are checked as well. A model method that returns
  `this.load(…)` needs its return type written (TypeScript says it "implicitly has return type 'any'"). Models without
  generated types, and a generic helper's `M extends Model`, take any attributes and relations, as before.
- **With `types/models.d.ts`, relation names are checked** in `with()`, `load()`, `loadMissing()`, `has()`,
  `whereHas()`, `withCount()` and the aggregates: fix a misspelt one. A name held in a `string` still passes.
- **Page prop types follow a model's `visible` list, and leave out hidden appends and relations**, as `toJSON()` does,
  and they type the relations `with()` and `load()` loaded and the model's appends: code reading a key the JSON
  doesn't have no longer typechecks. Run `node oriel model:types` (or `migrate`) to regenerate `types/models.d.ts`.
- **`with()` and `load()` return types carry what they load**: a type test expecting exactly `EloquentCollection<Post>`
  from them takes the new type.

New starter kits have two-factor login and password confirmation. An app made from a kit before alpha.16 keeps its
pages, and nobody is asked for a code: [Adding two-factor to an app made before
alpha.16](two-factor.md#adding-two-factor-to-an-app-made-before-alpha16) says what to copy.

## 0.1.0-alpha.15

- **Oriel's packages are pinned in new apps.** Nothing to do in an existing app, but you can pin it the same way
  (above).
- **`find()` with an array returns a collection** of the models it found, as Laravel's does. Code that called
  `find([1, 2])` expecting one model takes `.first()` of the result.
- **Two app classes with the same name are stored in a queued job by their folder**, as `Events.OrderShipped` and
  `Mail.OrderShipped`. A class whose name is its own keeps it. Deploy your app and its workers together.
- **A `limit()` in an eager-load constraint applies to each model**, as in Laravel 11: `Post.with({ comments: (query) =>
  query.limit(3) })` gives each post three comments. It needs SQLite 3.25, MySQL 8 or PostgreSQL.
- **`increment()` and `decrement()` on a model dispatch `updating` and `updated`.** An observer that should ignore them
  checks `wasChanged()` for the columns it cares about.
- **Two-factor counts wrong codes in the cache.** On several servers, or on Vercel, the cache store must be shared:
  `database` or `redis`.
- **`public/` publishes the same files everywhere:** `serve()`, `vercel:build` and `oriel export` leave out TypeScript
  files and dotfiles, except `.well-known/` and `.nojekyll`. `serve()` now serves `.well-known/`; the builds no longer
  copy other dotfiles, such as `.htaccess`, or `public/index.ts`.
- **Inner transactions started at once under one transaction run one after the other.** One that waits for a sibling
  started beside it never finishes: await them in turn, or start them from separate transactions.
- **Two-factor sign-in rehashes the password** when your hashing settings changed, as `Auth.attempt()` does, so with
  `auth.session` the user's other sessions end at their next sign-in after the change.
- **A password saved in the signed-in browser keeps that browser signed in**, a password reset included, whichever
  instance of the user saves it (with `auth.session`). A test that resets the password in its signed-in session, to
  stand for another browser, stays signed in now: reset in another session.
- **A chain's `catch` jobs and a batch's `then`, `catch` and `finally` go to the chain's or batch's connection and
  queue**, not the default: run a worker there.
- **`where(column, 'like', …)` on PostgreSQL compares the column as text**, as Laravel does, so it works on numbers and
  dates; a `citext` column compares case-sensitively there, so use `whereLike()` or `ilike` for those.
- **Page prop types leave out a model's hidden columns**, which never reached the page: code reading
  `props.user.password` no longer typechecks.
- **`inertia:stop-ssr` exits 1** with "Unable to connect to Inertia SSR server." when none is running, and
  **`inertia:start-ssr` exits 1** when its server is killed by a signal: a deploy script that stops SSR before starting
  it should allow the first to fail.

## 0.1.0-alpha.14

- **Database sessions keep no IP address or browser.** Set `client_details: true` in `config/session.ts` to keep
  storing them; the columns are already there.
- **Drivers are installed separately:** `better-sqlite3` for SQLite on Node, `@aws-sdk/client-s3` and
  `@aws-sdk/s3-request-presigner` for an `s3` disk, `@vercel/blob` for a `blob` disk. A missing one says which package
  to install.
- **A Live upload's `store()` moves the file.** Reset the property after storing it: a second `store()`, or
  `temporaryUrl()` after it, throws `UploadAlreadyStoredError`.
- **`TwoFactor.enableApp()` refuses an app that already works,** with `TwoFactorAppAlreadyEnabledError`: call
  `disableApp()` first.
- **`DB_URL` and `DB_CONNECTION` no longer reach your tests.** Use `TEST_DATABASE_URL` to test on PostgreSQL or MySQL.
- **A command registered as a class gets a new instance for each run.**
- Add `AuthenticateSession` to the `web` group in `bootstrap/app.ts` to end other sessions on a new password, and in
  `vitest.config.ts` replace `env: { ...TESTING_ENVIRONMENT }` with `...testingConfig()`.
