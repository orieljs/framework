---
"@orieljs/framework": patch
---

beta.0's speed work, measured: what paid stays, three changes that didn't are gone. With the fixes beta.0's review and its benchmark found.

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
