# Upgrade guide

Oriel is in beta, so a release can still change something your app relies on before 1.0. Each release's breaking
changes are listed below, newest first, each with what to do about it.

## Moving to a new version

A new app takes each Oriel package at the exact version of the installer that made it, so a later release changes
nothing in your app until you move to it. To move, set every `@orieljs/*` package in your `package.json` to the same
new version, exactly:

```sh
npm install --save-exact @orieljs/framework@0.1.0-beta.5 @orieljs/vite@0.1.0-beta.5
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

## 0.1.0-beta.5

Nothing has to change in an app.

- **On Node 24 and later, an `oriel` command and a stopped server end by themselves** instead of through
  `process.exit()`, which can hang there once the work is done
  ([nodejs/node#67596](https://github.com/nodejs/node/issues/67596)). Exit codes are the same. Something your code leaves
  open or running, such as a timer or a connection of its own, goes on for up to a tenth of a second and is then cut off;
  close it in `app.onShutdown()` to end at once. `beforeExit` listeners run, and so does code after
  `await runConsoleAndExit(…)` in an app's `oriel` file.
- **An app that fails as it boots prints its error with `console.error()`** and ends with 1, as before, when `oriel` runs.
  With an `uncaughtException` or `unhandledRejection` listener of your own, the error goes to it, as before.

## 0.1.0-beta.4

Nothing has to change in an app.

- **A redirect's `toResponse()` is typed as the `HttpResponse` it gives**, and the request is optional, so a middleware
  that returns `next(request)` or a redirect can be typed `Promise<HttpResponse>`. One typed
  `Promise<HttpResponse | Response>` or `Promise<Response>` keeps type-checking.
- **The `file` cache store's locks hold after a crash**: when a process ended while it held a key's lock and several others
  waited for it, two of them could get it at once, so a count was lost or two `add()` calls both succeeded. Update every
  process that shares the cache folder: one still on an earlier release can do this to the others.

## 0.1.0-beta.3

- **`next()` answers with an `HttpResponse`, Oriel's own response, not a web `Response`**: requests are now served on
  Node's own objects, and a web `Response` is made only where one is asked for. An `HttpResponse` has every member of a
  web `Response` (`status`, `headers` with web `Headers`' methods, `text()`, `json()`, `body` and the rest), so a
  middleware typed to return `Promise<Response>` keeps type-checking, and a middleware or a route may still return a web
  `Response`. `HttpResponse` (from `@orieljs/framework/contracts`) is the type to use from now on, as `make:middleware`
  writes it:

  ```ts nocheck
  async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    return next(request)
  }
  ```

- **`instanceof Response` on what `next()` returns is false**: use `instanceof HttpResponse` (`HttpResponse` from
  `@orieljs/framework`), or `HttpResponse.isResponse()` for either kind; `response.toWeb()` makes a web `Response`
  when a library needs one.
- **A middleware's `terminate(request, response)` gets the `HttpResponse`.**
- **A JSON resource's `withResponse(request, response)` gets the `HttpResponse`**: set headers on it as before.
- **What else gives an `HttpResponse`**: `response()` and every `ResponseFactory` method, `redirect().toResponse()`,
  `JsonResource.toResponse()`, `ExceptionHandler.render()` and `Router.dispatch()`. Each reads as a web `Response`, so
  code typed with `Response` keeps type-checking; where a real web `Response` is needed (`instanceof Response`, or
  handing it to a library or a host that takes one), call `.toWeb()` on it.
- **A response is changed in place as it goes out** (cookies, the session, headers through `withHeaders()`), so make a
  new one for each request: a response object kept in a variable and returned for a second request is refused with a
  500, and the error is reported.
- **An app's own Http kernel keeps working**: the Node server calls a kernel's `handleSource()`, and a kernel without
  one (such as a copy of the old `ClosureKernel`, from the 0.1.0-alpha.16 guide) gets `handle()` with a web
  `Request`, as before; a subclass of Oriel's `Kernel` that overrides `handle()` has its override run under the Node
  server too. A new kernel implements `handleSource(source)` as well, to answer without a web `Request`.
- **Header values and a response's `statusText` are checked when they're set**: one a server can't send (a character
  past Latin-1, such as an unencoded `/tags/日本` in a redirect, or a control character) throws a `TypeError` there, as
  a web `Headers` does, so it is reported as a 500 instead of cutting the connection.
- **A text response with no `Content-Type` is `text/plain;charset=UTF-8`** on Node too, as it already was on Bun and in
  tests.
- **A custom cache store implements `touch(key, seconds)`**: the `CacheStore` type gains it (Laravel 13's
  `Cache::touch()`: the key's expiry set anew, its value left alone, `false` when the key is missing), and the rate
  limiter uses it to give a count that vanished mid-window the rest of that window. The `MapStore` in
  [Adding custom cache drivers](cache.md#adding-custom-cache-drivers) shows one. A class of yours that implements
  `CacheRepository` or `CacheManager` (a test's fake cache, for one) needs `touch(key, ttlSeconds)` too. Run your type
  check to find them: the app starts without the method, and a rate limit throws a `TypeError` later, the first time a
  count vanishes.
- **A new app's Tailwind is 4.3.5, and the Solid kit's `solid-js` 1.9.20**: the versions earlier releases pinned
  (4.3.3 and 1.9.16) allow packages that now have advisories (`source-map-js`, and `seroval` for Solid's server
  rendering), and the fixed versions too. In an app made from an earlier release, `npm audit fix` updates the two
  within those ranges; raise the pins as well if you like:

  ```sh
  npm install --save-exact --save-dev tailwindcss@4.3.5 @tailwindcss/vite@4.3.5
  npm install --save-exact solid-js@1.9.20
  ```

- **`request.raw` after the body was parsed** (JSON, a form) is a web `Request` made with those bytes and the request's
  signal on every runtime, so it can be read again; a body of another type is left unread for `request.raw` to stream.

## 0.1.0-beta.2

- **A new app gets vite 8.4.1 and vitest 5.1.2, and one made from the Angular kit `@angular/build` 21.2.32**: the
  versions earlier releases pinned (vite 8.3.1, vitest 5.0.1, and `@angular/build` 21.2.26 with its own vite 7.3.6)
  have advisories for the development server and the test runner; a production install has none. In an app made from
  an earlier release, raise them:

  ```sh
  npm install --save-exact --save-dev vite@8.4.1 vitest@5.1.2
  ```

  An app made from the Angular kit adds `@angular/build@21.2.32` to the same command. With pnpm, its
  `"@angular/build>vitest"` peer rule (in `pnpm-workspace.yaml`, or under `pnpm` in `package.json`) names the old
  vitest: make it `5.1.2`.

## 0.1.0-beta.1

- **A query's `update()` sends a string written to a date column as given**, as before beta.0: the database reads it
  (`'2026-01-05 00:00:00'`, or PostgreSQL's `'infinity'`). Numbers (Unix seconds) and `Date`s are still stored as a
  save stores them.
- **A new app sizes its database pool from `DB_POOL_MAX`** (`pool: { max: Number(env('DB_POOL_MAX', 10)) || 10 }` on the
  `pgsql` and `mysql` connections of `config/database.ts`). With `serve --workers`, each worker opens its own pool, so
  an app serving on many cores can pass the database's connection limit (PostgreSQL's is 100): add the line to your
  connections and set `DB_POOL_MAX` as [Every core](deployment.md#every-core) says.
- **An app made from an Inertia kit can stop its recovery-codes route from making codes**: its
  `TwoFactorController.recoveryCodes()` calls `TwoFactor.recoveryCodes(user)`, which makes new codes when the user has
  spent them all, on a `GET` the user may never see. Call `TwoFactor.storedRecoveryCodes(user)` there instead, as a new
  app's controller does: it answers `[]` until the user makes new ones.
- **The Vue and Svelte kits' two-factor pages fetch their QR code and setup key only when their state changes**, not
  on every props update (a wrong code at Confirm fetched both again). In an app made from the Vue kit, watch the three
  values in `resources/js/pages/Settings/TwoFactor.vue`:
  `watch([() => page.props.enabled, () => page.props.settingUp, () => page.props.showRecoveryCodes], load)`. In one
  made from the Svelte kit, copy the `shown` value and the `$effect` after it from a new app's
  `resources/js/pages/Settings/TwoFactor.svelte`.
- **A session clean-up that fails no longer fails the request**: a `gc()` that throws (two processes deleting expired
  sessions at once can deadlock, or SQLite answers busy) is reported, and the page is answered as usual.
- **A chained job's announcement no longer fails the job that finished**: when a `JobQueued` listener throws for a
  chain's next job, or that job can't be restored for its event, the error is reported and the finished job counts as
  processed (it failed and was retried, which pushed the next job again).
- **Relation names**: a `belongsTo()` called outside a relation method is named after the related model (`user`), and
  so is one built by a method that calls another of the model's own methods first, or one wrapped by a decorator; name
  those in the fourth argument. An override that calls `super.author()` keeps `author`.
- **Live: once a page-wide `o:submit-window-once` or `o:submit-document-once` has run, other forms submit natively
  again**; the directive's own form, or one inside its element, stays prevented.
- **In a scrambled build, the page sent in place of a `cache.headers` 304** (because a cookie was added on its way out)
  **has the renamed class names**, as every other page.
- **Oriel's global middleware are built for each request again**, as before beta.0: an `app.resolving()` callback on
  one of them runs on every request.
- **The file cache store's lock files name their holder** (`host/pid/…`, and on Linux the PID namespace), and a lock
  whose holder ended on this machine is taken over at once. During a rolling deploy, a lock a beta.0 process left
  waits its 10 s as before.

## 0.1.0-beta.0

- **`cache.headers` leaves a page alone when a cookie is added on its way out**, as its docs said: a `web` route, whose
  session and `XSRF-TOKEN` cookies come after it, no longer sends its `Cache-Control` or `ETag`, so a shared cache can't
  hand one visitor's session to another. To let a CDN keep a page, serve it from a route outside the `web` group.
- **URLs Oriel builds encode `!`, `'`, `(`, `)` and `*` in their query strings** (`%21`, `%27`, `%28`, `%29`, `%2A`), as
  Laravel's do, so a signed URL with an apostrophe in a value now validates. Your routes read the same values; only code
  that compares URL strings sees the change. Signed links sent before still validate.
- **Queue workers and scheduled tasks pause while the app is down**, as in Laravel 11: during `oriel down`,
  `queue:work` takes no job. It sleeps for `--sleep` seconds and checks again; `--once` sleeps, then exits; and
  `queue:listen` pauses with it. A worker that must keep working takes `--force` (`queue:work --force`, `queue:listen
  --force`). `schedule:run` and `schedule:work` skip every task, and a task that must keep running calls
  `evenInMaintenanceMode()`. On Vercel nothing changes: the cron route already answers 503 while the app is down.
- **A dotted `doesntHave()` and `whereDoesntHave()` mean what Laravel's do**: `User.doesntHave('posts.comments')` gives
  the users with no post that has comments; it gave the users with a post without comments. For the old meaning, write
  `User.whereHas('posts', (query) => query.doesntHave('comments'))`.
- **A factory's own attributes win over `for()`**: a `state()`, or an attribute given to `create()` or `make()`, that
  sets the parent's key is kept, and the `for()` factory then creates no parent, as in Laravel.
- **`createMany()` makes one `for()` parent for all its records**, as `count(n).create()` does.
- **A `UserFactory` that overrides `attributesFor()` passes its third argument on**, or `for()` makes a parent for every
  user: `attributesFor(overrides: Attributes, index: number, parents?: FactoryParents)` and
  `super.attributesFor(overrides, index, parents)`, with `type FactoryParents` from `@orieljs/framework`. A new app's
  factory does this.
- **A number written to a `date` or `datetime` attribute is Unix seconds**, as the `timestamp` cast and Laravel read it:
  it was read as milliseconds. Where you wrote `Date.now()`, write `new Date()`. A query's `update()` now applies the
  model's date casts too, so a number, a `Date` or a date string there is stored as a save stores it.
- **`associate()` loads the parent under the relation method's name**: `post.author().associate(user)` sets `author` (in
  `getRelation()`, `relationLoaded()` and `toJSON()`), not `user`, the related class's name.
- **Types: an accessor over a column types the attribute as its return type**, on the model and in page props, as that
  is the value both get: with `getPriceAttribute(): string` over an integer `price`, `post.price` is a `string`. Run
  `node oriel model:types` (or `migrate`) to rewrite `types/models.d.ts`. Code that used the column's type fails to
  typecheck where it failed at run time. `create()`, `fill()` and `setAttribute()` still take the column's type, but an
  assignment to the property takes the accessor's: write `post.price = 1999` as `post.setAttribute('price', 1999)`.
- **Types: the first argument of `firstOrCreate()`, `firstOrNew()`, `updateOrCreate()` and `createOrFirst()` takes columns
  only**: it is a search, so a set mutator's key there failed as an unknown column. Move it to the second argument.
- **`TwoFactor.disableApp()` forgets the user's recovery codes, and `confirmApp()` always makes new ones**, as Fortify
  does: codes printed for an app the user removed stop working. After `confirmApp()`, show
  `TwoFactor.recoveryCodes(user)`; a call to `regenerateRecoveryCodes()` there can go.
- **The code that confirmed an authenticator app can't also complete a login**, as in Fortify: `confirmApp()` spends its
  30-second step. A test that confirms the app and then signs in with a code takes the app's next code: call
  `t.travel(30).seconds()` before it, as a new app's `tests/Feature/Auth/TwoFactorChallenge.test.ts` does.
- **`collect()` on validated input returns a Collection**, as Laravel's: `request().safe().collect('tags')` and a
  validator's `safe().collect()` give a `Collection` of the same values. Add `.all()` where you need the array. Code
  typed against the `HttpRequest` contract gets an `Enumerable` (`all()`, `count()`, `isEmpty()`, `toArray()` and
  iteration): call `.all()` there before an array method.
- **The Inertia kits' Settings → Two-factor page fetches its QR code, setup key and recovery codes as JSON**, from
  `two-factor.qr-code`, `two-factor.secret-key` and `two-factor.recovery-codes` (behind `auth` and `password.confirm`,
  answered with `Cache-Control: no-store`). None of them is in the page's props, its HTML, the session or the browser's
  history, and the page works on plain http away from `localhost`. An app made from an Inertia kit keeps its alpha.16
  page, which encrypts its history and so needs https or `localhost`, flashes new recovery codes into the session in
  plain text, and can show them again on Back. To move to the new page, copy these from a new app of the same stack:
  - `app/Http/Controllers/Settings/TwoFactorController.ts`;
  - the two-factor group of `routes/settings.ts`, with three new routes and no `inertia.encrypt`;
  - `resources/js/lib/two-factor.ts`;
  - `resources/js/pages/Settings/TwoFactor.*`;
  - the three new names in `KIT_ROUTES` (`app/Support/GettingStarted.ts`);
  - `tests/Feature/Settings/TwoFactorAuthentication.test.ts`, whose old copy reads the props the page no longer gets.
- **Page types name a relation with capitals in a row as `toJSON()` does**: a loaded `latestPDF` is typed `latest_pdf`,
  no longer `latest_p_d_f`, a key that never arrives. Read it under the new key; a `visible` or `hidden` list naming
  `latest_pdf` now applies to its type too.
- **The Live client reloads the page on a 423 only for `password.confirm`'s answer**
  (`{"message":"Password confirmation required."}`). An action of yours that answers 423 for its own reason no longer
  reloads the page: the request fails with `live:request-failed`, as other refusals do.
- **An unchanged encrypted cookie goes back with the value the browser sent**, instead of a fresh encryption of the same
  value; a cookie read with a key from `previous_keys` is still encrypted again with the current key.
- **SQLite file databases run in WAL mode**, with `synchronous: 'normal'` and a 5 s `busy_timeout`, unless the
  connection in `config/database.ts` sets those keys (a new app's lists them): a write no longer waits on a full disk
  sync, and several processes can share the file. SQLite keeps `database.sqlite-wal` and `database.sqlite-shm` beside
  it (a new app's `.gitignore` covers them): back it up with `.backup`, not by copying the file while the app runs. Set
  `journal_mode: 'delete'` and `synchronous: 'full'` for the old behaviour. A database file stays in WAL mode once
  opened in it, and SQLite can't open such a file in a read-only folder: to ship one read-only, open it once with
  `journal_mode: 'delete'` where it can be written, which turns it back.
- **`serve --workers=<n|auto>`** (and `serve()`'s `workers`) runs one process per core. Each process has its own
  `array` cache, `memory` rate limits and `array` sessions: with more than one, keep them in a shared store.
  `RunningServer` has `workers`, and so does `ResolvedServeOptions` (code that builds one for `serveNode()` or
  `serveBun()` adds `workers: 1`); `about` shows the processes `--workers=auto` starts.
- **In production, `oriel down` and `oriel up` take effect within a second** with the `file` driver: each server
  process reads `storage/framework/down` at most once a second. The `cache` driver reads its store on every request,
  as before.
- **In production, a new build's scrambled class names are picked up within a second**: each server process checks
  `bootstrap/cache/classes.json` at most once a second.
- **In production, a new file at the top of `public` is served within a second**; files inside its folders, such as
  `public/build` and `public/storage`, are found at once, as before.
- **Contracts gained members**: `MiddlewareConfigurator` has `getGlobalMiddleware()`, and `ScheduledEvent` has
  `evenInMaintenanceMode()` and `runsInMaintenanceMode()` (`isDue()` and `Schedule.dueEvents()` take an optional
  `downForMaintenance`), and `RateLimiter` has `decrement()`. A test double of one in your app
  must add them; TypeScript lists what's missing.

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
- **The Live client reloads the page when an update answers 423**, as it does on 401, once: another 401 or 423 within
  ten minutes, before an update succeeds, leaves the page as it is. That is `password.confirm`'s answer once a
  confirmation runs out. An action of yours that answers 423 for its own reason gets a reload.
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
