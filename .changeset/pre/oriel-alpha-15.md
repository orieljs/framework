---
"@orieljs/framework": patch
---

Fixes: sign-in, the queue, the database, scrambling, and versions in new apps.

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
