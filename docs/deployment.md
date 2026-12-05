# Deployment

To run your app in production, build its assets, set its environment, and keep its server, queue workers and
scheduler running under a process manager.

## Introduction

An Oriel app is a long-running process: one server answers every request, where a PHP app starts afresh for each one.
So deploying it means starting that process, keeping it running, and restarting it with each new version, along with
the processes beside it: the queue workers, the scheduler and, for the Inertia kits with server-side rendering, the
SSR server.

An app whose pages are the same for every visitor can skip the server altogether: [Static export](export.md) saves its
pages as files any static host serves. On Vercel, your app runs without a server of its own, in a function that starts
when requests come: see [Deploying to Vercel](#deploying-to-vercel).

## Server requirements

Your server needs **Node 22** or later, or **Bun 1.2** or later. On Node, your app's TypeScript runs through `tsx`,
which every app has as a dependency; Bun runs it as it is. There is no compile step for your server code.

Each database and disk needs its driver in your dependencies: `better-sqlite3` for SQLite on Node (a new Node app has it,
and Bun has SQLite built in), `pg` for PostgreSQL, `mysql2` for MySQL, `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner`
for an `s3` disk, `@vercel/blob` for a `blob` disk. A driver that's missing says so the first time it's used, with the
command that installs it.

## Building your application

On each deploy, install the dependencies from your lockfile, build the assets, and run the migrations:

```sh
npm ci
npm run build
node oriel migrate --force
```

`npm run build` writes your pages' scripts and styles into `public/build`, and, in the Inertia kits with server-side
rendering, the SSR bundle into `bootstrap/ssr`. The API kit has no `build` script: skip that step. `migrate` asks
for `--force` in production, since it changes your database.

Leave `public/hot` off your server: Vite writes it while `npm run dev` runs, and while it exists, your pages load their
assets from a Vite dev server rather than from `public/build`. Git ignores it, so a deploy from your repository
doesn't have it.

## Configuring the environment

Give your server its own values, in its environment or in its own `.env` (see [Configuration](configuration.md)). At
least:

```dotenv
APP_ENV=production
APP_DEBUG=false
APP_KEY=base64:...
APP_URL=https://example.com
```

`APP_KEY` must be the same on every server of the app, and stay the same from one deploy to the next: it decrypts
your cookies and sessions, and checks your signed URLs. Generate it once, with `node oriel key:generate --show`.

In production, `migrate` and the other commands that change your data need `--force`, `key:generate` won't replace a
key that is set, `migrate` doesn't rewrite `types/models.d.ts`, and the kits' dashboard hides its Getting started
checklist.

## Server configuration

### Running the server

`public/index.ts` is your app's production entry point. It creates your app and serves it:

```sh
node --import tsx public/index.ts
```

On Bun, run `bun public/index.ts`. The server listens on the address the `HOST` variable names, or `SERVER_HOST`, or
`127.0.0.1`, and on the port `PORT` names, or `SERVER_PORT`, or 8000. It serves with `node:http` on Node and
`Bun.serve()` on Bun.

`node oriel serve` runs the same server through your app's command line, and takes `--host` and `--port`; `npm start`
runs it too, and so does the CI workflow the installer writes. Leave `--watch` out in production: it restarts the
server on every file change.

#### Every core

One process serves on one core. `node oriel serve --workers=auto`, or `workers: 'auto'` in `public/index.ts`, serves
with one process per core (`--workers=4` with four): the first process starts the others, its workers, and each boots
your app and serves on the same port. A worker that dies is replaced, after a pause that grows if they keep dying, and
SIGTERM to the first process shuts every worker down as one process [shuts down](#shutting-down). If a worker fails
before any is listening (a port in use, an error at boot), the server stops with exit code 1 and the worker's error.
Bun spreads connections across processes on Linux only; elsewhere it serves with one process.

Each worker has its own memory, so what an app keeps in memory counts per process: the `array` and `memory` cache
stores, and the rate limits counted in them, and `array` sessions. With more than one worker, keep them in a store the
processes share: the database, Redis or files. Maintenance mode's `file` driver and a SQLite file in WAL mode (the default) are
shared already.

Each worker also opens its own database pool, of up to `pool.max` connections (`DB_POOL_MAX` in a new app's
`config/database.ts`, 10 by default), so the server can open workers × `pool.max` connections in all. PostgreSQL
accepts 100 by default and MySQL 151, so on a machine with many cores set `DB_POOL_MAX` to keep the total below the
database's limit, with room for migrations and other clients: on 16 cores against PostgreSQL's 100, `DB_POOL_MAX=5`.
A connection pooler such as PgBouncer in front of the database is the other way.

While you update the app, `node oriel down` answers every request with a 503 page and pauses your queue workers and
scheduled tasks, and `node oriel up` brings it back
([Maintenance mode](configuration.md#maintenance-mode)). With several servers, keep maintenance mode in a shared cache
store.

### Containers

In a container, the server must listen on every interface, not only on `127.0.0.1`, or nothing outside the container
reaches it. Set `HOST=0.0.0.0` in the container's environment: `public/index.ts` and `node oriel serve` both read it.
`node oriel serve --host=0.0.0.0` does the same for one run.

`serve()` takes these options, in `public/index.ts`:

| Option | What it does |
| --- | --- |
| `hostname` | The address to listen on (default: `HOST`, then `SERVER_HOST`, then `127.0.0.1`) |
| `port` | The port (default: `PORT`, then `SERVER_PORT`, then 8000; 0 picks a free one) |
| `keepAliveTimeout` | How long an idle keep-alive connection stays open, in seconds, on Node (default: 65, past the 60 of common load balancers) |
| `requestTimeout` | How long a request may take, in seconds; on Bun, how long a connection may stay idle, at most 255 (default: 300; 0 is none) |
| `publicPath` | The folder whose files are sent as they are (default: `public`); `false` turns it off |
| `shutdownTimeout` | How long a shutdown waits for the requests in flight, in milliseconds (default: 10000) |
| `signals` | Whether SIGINT and SIGTERM shut the server down (default: `true`) |
| `runtime` | `'node'` or `'bun'` (default: the one running) |
| `workers` | The processes to serve with: a number, or `'auto'` for one per core (default: 1) |
| `onListen` | Called once the server listens, with its `url` and `workers` (default: prints "Server running on [url].") |

```ts title="public/index.ts"
// @filename: bootstrap/app.ts
import type { Application } from '@orieljs/framework'
export declare function createApplication(): Promise<Application>
// ---cut---
import { serve } from '@orieljs/framework'
import { createApplication } from '../bootstrap/app'

// Production entry: `node --import tsx public/index.ts`, or `bun public/index.ts`.
await serve(await createApplication(), { keepAliveTimeout: 75 })
```

Behind a load balancer, keep `keepAliveTimeout` longer than the balancer's own idle timeout, so the app never closes a
connection the balancer is about to reuse.

Point your container's health check at the [health route](#the-health-route), `/up`.

### Static files

The server sends a file that exists in `public` before your routes run, so `public/build` and your icons need no
other web server. The built assets, under `/build/assets/`, are sent with a year-long, immutable cache header, as
their names change with their content. TypeScript files and dotfiles in `public` are never sent, by `serve()`,
`vercel:build` or an export, except the `.well-known` folder (app links, `security.txt`, domain verification) and
the `.nojekyll` file at its top.

In production, each server process lists the top of `public` at most once a second, so a request whose path starts
with no name there goes straight to your routes, with no file-system check: a new file at the top of `public` is sent
within a second. A file inside a folder of `public`, such as `public/build` or the uploads `storage:link` puts under
`public/storage`, is found at once. Outside production every request checks the file system.

A web server or a CDN in front of your app can serve `public` itself; then pass `publicPath: false` to `serve()`.

### Behind a proxy

Behind a load balancer or a proxy that ends TLS, your app sees the proxy's request: plain HTTP, from the proxy's
address. List your proxies in `http.trusted_proxies`, in `config/http.ts`, so that `request().ip()`, `url()` and
`route()` use the client's address, scheme and host from the `X-Forwarded-*` headers.
[Configuring trusted proxies](requests.md#configuring-trusted-proxies) shows the settings.

When the proxy passes any `Host` on to your app, as a catch-all virtual host does, turn on
[`trustHosts()`](requests.md#configuring-trusted-hosts), so your app answers only your own host names. A proxy that
routes only your domains to the app already does that. A load balancer whose health check sends an IP address or an
internal name as `Host` gets a 404 from `/up` then: list that host in `at`.

### Directory permissions

Your app writes into `storage`: its logs, uploaded files, and the file cache and sessions when you use those drivers.
The user that runs it needs write access there, and in `database` when you use SQLite.

### Shutting down

On SIGTERM or SIGINT, the server stops taking new connections and lets the requests in flight finish, for up to 10
seconds (`shutdownTimeout`). Then the app shuts down: it closes the database pools and the Redis connections that the
cache, the queue and the session opened, and writes out its logs. Then the process exits with code 0. A process
manager that sends SIGTERM to stop or restart your app gets a clean exit, with no log line lost and no request cut
short, unless it takes longer than 10 seconds. When closing the handles takes more than 10 seconds, the rest are given
up on, so the process always exits.

The `oriel` commands shut down the same way when they finish, and a queue worker finishes its current job first.

## Optimization

> [!NOTE]
> Laravel caches its configuration, routes, events and views before it serves (`optimize`, `config:cache`,
> `route:cache`, `event:cache`, `view:cache`), since each PHP request would read them again. Oriel's process reads
> them once, when it starts, and keeps them: there is nothing to cache, and none of those commands exists.

## Queue workers

A queue worker is a process of its own: `node oriel queue:work` takes jobs off the queue until it is stopped (see
[Running the queue worker](queues.md#running-the-queue-worker)). Keep your workers running with a process manager,
such as Supervisor or systemd, which starts a new worker whenever one exits.

A worker stops by itself in a few cases, so that the process manager starts it again with a clean slate:

- `--memory`: when its JavaScript heap passes this many megabytes, 512 unless you set it (exit code 12).
- `--max-jobs` and `--max-time`: after that many jobs, or seconds (exit code 0).
- A job that runs past its timeout (exit code 1).
- `queue:restart` (exit code 0, after the current job).

Since a worker also exits with code 0, the process manager must restart it on every exit, not only on a failure. A
Supervisor program for two workers:

```ini
[program:blog-worker]
process_name=%(program_name)s_%(process_num)02d
command=node oriel queue:work --sleep=3 --tries=3 --memory=512 --max-time=3600
directory=/var/www/blog
autostart=true
autorestart=true
stopasgroup=true
killasgroup=true
user=www-data
numprocs=2
redirect_stderr=true
stdout_logfile=/var/www/blog/storage/logs/worker.log
stopwaitsecs=3600
```

`stopwaitsecs` gives a worker time to finish its current job when Supervisor stops it: set it longer than your
longest job.

### Restarting the workers

A worker loads your code once, so after a deploy it still runs the old code. Tell every worker to stop after its
current job:

```sh
node oriel queue:restart
```

The process manager then starts each one again, on the new code. `queue:restart` leaves its signal in your app's
default cache store, which the workers read after each job, so the workers and the command must share that store:
the `database` store of a new app does, as long as they share the database. With the `array` store, a worker never
sees the signal. While the cache can't be read, a worker goes on working.

## Task scheduling

The scheduler runs the tasks you schedule in `routes/console.ts`. Run `schedule:run` every minute with cron, and it
runs the tasks that are due:

```sh
* * * * * cd /var/www/blog && node oriel schedule:run >> /dev/null 2>&1
```

Where you have no cron, as in many containers, run `node oriel schedule:work` under your process manager instead: it
runs the due tasks every minute until it is stopped.

## The SSR server

The React, Vue, Svelte and Solid kits render their pages on the server through a separate SSR server. Keep it running
beside your app, under your process manager:

```sh
node oriel inertia:start-ssr
```

On Bun, add `--runtime=bun`. It runs the bundle that `npm run build` wrote into `bootstrap/ssr`, on the port of
`INERTIA_SSR_URL` (`http://127.0.0.1:13714` unless you set it), and exits when the bundle does. When no SSR server
answers, your pages are rendered in the browser instead, so a restart doesn't break them.

After a deploy, stop it, and let the process manager start it on the new bundle:

```sh
node oriel inertia:stop-ssr
```

The Angular kit, the Live kit and the API kit have no SSR server.

## Reloading services

After a deploy, every long-running process must restart to run the new code: your server, your queue workers and
your SSR server. Restart the server through your process manager, then:

```sh
node oriel queue:restart
node oriel inertia:stop-ssr
```

Laravel's `reload` command, which does both, isn't in Oriel.

## Deploying to Vercel

On Vercel there is no server to keep running: Vercel's CDN sends the files in `public`, and every other request goes
to a function that runs your app. `node oriel vercel:build` writes both into `.vercel/output`, the folder Vercel
deploys (its [Build Output API](https://vercel.com/docs/build-output-api)): `static` holds `public`, whose built
assets are cached for a year as `serve()` sends them, and the function holds your app's code,
`public/build/manifest.json` and your production dependencies. Your `.env` files and your
SQLite databases are left out: the secrets come from Vercel's environment variables, and the database from a server.

### Setting up the project

Add a `vercel.json` to your app, so that Vercel's build runs the command:

```json title="vercel.json"
{
  "framework": null,
  "buildCommand": "npm run build && node oriel migrate --force && node oriel vercel:build"
}
```

The API kit has no `build` script: leave `npm run build &&` out. Then import your repository in Vercel, or deploy from
your machine with `npx vercel deploy`: either way, the build runs on Vercel's machines, which run Linux, as its
functions do. The function holds native packages built for the machine that ran the build, such as esbuild, which
`tsx` needs, so a function built on macOS or Windows fails on Vercel. `vercel:build` warns when it runs elsewhere than
Linux: don't deploy that build with `vercel deploy --prebuilt`.

`migrate --force` runs on every deploy, the previews' too. Give the Preview environment a database of its own, such as
a branch of your production database, so that a preview never migrates your live data.

### Environment variables

Set your app's values in the project's settings, under Environment Variables:

```dotenv
APP_ENV=production
APP_DEBUG=false
APP_KEY=base64:...
APP_URL=https://example.vercel.app
DB_CONNECTION=pgsql
DB_URL=postgres://...
SESSION_DRIVER=database
CACHE_STORE=database
QUEUE_CONNECTION=sync
INERTIA_SSR_ENABLED=false
```

Vercel gives them to the build, which runs the migrations, and to the function. PostgreSQL needs `pg` in your
dependencies (`npm install pg`); Vercel's Marketplace has PostgreSQL databases with a free plan, which set `DB_URL`'s
value for you under a name of their own, such as `DATABASE_URL`: copy it into `DB_URL`. When the address says
`sslmode=require`, as Neon's do, `pg` warns on every cold start: write `sslmode=verify-full`, which also checks the
server's certificate.

### What changes on Vercel

Vercel starts an instance of the function when requests come, and stops it when they stop. The first request to a new
instance boots your app; the next ones reuse it. Nothing your app keeps in memory or on disk outlasts the instance,
and each instance has its own, so:

- **Your database is a server**, PostgreSQL or MySQL. The function's files are read-only, so SQLite can't write.
- **Sessions and the cache** need a store every instance shares: `database` (the kits have the `sessions` and `cache`
  tables' migrations) or `redis`. Sessions can also use `cookie`. `file` and `array` don't outlast the instance.
- **Logs** go to stderr, which Vercel's logs show: the function sets `LOG_CHANNEL=stderr` when you don't set it.
- **Work after the response** goes to Vercel's `waitUntil()`: the function answers as soon as the response is written,
  and Vercel keeps it running for the [terminating work](lifecycle.md#finishing-up), such as the jobs you dispatched
  with `dispatchAfterResponse()`, up to the function's time limit.
- **Vercel's proxy is trusted.** Every request reaches the function through it, and it sets the `X-Forwarded-*`
  headers itself, so the function trusts them when `trusted_proxies`, in `config/http.ts`, is empty: your URLs keep
  the browser's `https`, and `request().ip()` is the visitor's (see
  [Configuring trusted proxies](requests.md#configuring-trusted-proxies)).
- **Files your app stores** go on the `blob` disk, a Vercel Blob store, or an `s3` disk (see
  [The Vercel Blob driver](storage.md#the-vercel-blob-driver)): the `local` and `public` disks write into `storage`,
  which the function can't.
- **The function carries your `dependencies`**, so list `pg` (or `mysql2`) and `@vercel/blob` there, and move
  `better-sqlite3` to `devDependencies` when your tests use it: then the function holds only the drivers it uses.
- **No queue worker runs.** With `QUEUE_CONNECTION=sync`, a job runs during the request that dispatches it. Your
  scheduled tasks run through Vercel Cron (see [Scheduled tasks](#scheduled-tasks)).
- **Inertia pages render in the browser**, as they do when no SSR server answers: the SSR server doesn't run on
  Vercel. `INERTIA_SSR_ENABLED=false` skips asking it.
- **Maintenance mode needs a shared cache store**: set `APP_MAINTENANCE_DRIVER=cache` and `APP_MAINTENANCE_STORE` to a
  `database` or `redis` store, then run `node oriel down --env=production` on your machine, with the production
  database or Redis in your `.env.production` ([Maintenance mode](configuration.md#maintenance-mode)). The default,
  a file, doesn't reach the function. Run it with Node: Bun loads `.env` first, and its values win, so
  `bun oriel down --env=production` would take down the store your local `.env` names.
- **Each preview has its own host**, so with [`trustHosts()`](requests.md#configuring-trusted-hosts) on, list them
  beside `APP_URL`'s: `middleware.trustHosts({ at: [/^my-app-[a-z0-9-]+-my-team\.vercel\.app$/] })`.

### Caching pages on the CDN

Pages that are the same for every visitor can be kept by Vercel's CDN, so that most requests for them never reach the
function. The `cache.headers` middleware sets their `Cache-Control`: `s_maxage` is how many seconds the CDN keeps a
page, and `stale_while_revalidate` how long it may still send the old copy while it fetches a new one:

```ts title="routes/web.ts"
import { Route, StartSession, VerifyCsrfToken, view } from '@orieljs/framework'

Route.get('/pricing', () => view('pricing'))
  .middleware('cache.headers:public;s_maxage=3600;stale_while_revalidate=60')
  .withoutMiddleware(StartSession, VerifyCsrfToken)
```

`cache.headers` leaves a response that sets a cookie alone, so that the CDN never hands one visitor's cookies to the
next. The `web` group's `StartSession` and `VerifyCsrfToken` set cookies on every page: take them off the pages you
cache, as above. Those pages have no session, so they can't show who is signed in. Their Live components still work:
they get a session with their first update (see [Pages cached without a session](live.md#pages-cached-without-a-session)).

### Scheduled tasks

No `schedule:work` runs on Vercel, so Vercel Cron calls your app's scheduler instead. When your app schedules any task,
`vercel:build` adds a cron that calls `/_oriel/schedule`, daily at 03:00 UTC. Add a `CRON_SECRET` to the project's
environment variables (a long random string): Vercel sends it with every call, and without it the route answers 404,
so nobody else can run your tasks.

Each call runs every task that fell due since the previous call, once, however often it fell due in between: a task
scheduled every five minutes runs once a day, and a task at 04:00 runs at the next morning's call. The first call after
a deploy, with no earlier call recorded, covers one full period of the cron back, as every later call does: for a daily
cron, from the day before's run time. So a task due just before you deploy still runs. `vercel:build` names
the tasks due more often than the cron. Vercel's Hobby plan runs a cron at most once a day, sometime within the hour
you chose; a paid plan can call more often:

```sh
node oriel vercel:build --cron="*/10 * * * *"
```

`--cron=false` writes no cron.

While the app is down for maintenance, the cron route answers 503, like any other route, so no task runs, those with
`evenInMaintenanceMode()` included; the first call after `up` runs what fell due meanwhile, once each.

## Debug mode

`debug` in `config/app.ts` reads `APP_DEBUG`, and decides how much an error response shows (see
[Error handling](errors.md#configuration)).

> [!WARNING]
> In production, `APP_DEBUG` must be `false`. The debug page shows your source code and your error messages, which
> can hold secrets, to anyone who triggers an error.

## The health route

A new app answers `/up` with a small page and a 200 when it is running, for your uptime monitor, your load
balancer or your container's health check. The route is outside the `web` middleware group, so it starts no session.
`health` in `withRouting()`, in `bootstrap/app.ts`, sets its URI:

```ts
Application.configure({ basePath: '.' }).withRouting({ web: 'routes/web.ts', console: 'routes/console.ts', health: '/status' })
```

Each request to it dispatches the `DiagnosingHealth` event. A listener can check what your app needs, such as its
database, and throw when it fails:

```ts title="app/Providers/AppServiceProvider.ts"
import { DB, DiagnosingHealth, Event, ServiceProvider } from '@orieljs/framework'

export class AppServiceProvider extends ServiceProvider {
  override boot(): void {
    Event.listen(DiagnosingHealth, async () => {
      await DB.select('select 1')
    })
  }
}
```

When a listener throws, the route answers 500, "Application experiencing problems", and the error is reported. With
`APP_DEBUG=true`, the error page shows the error instead.
