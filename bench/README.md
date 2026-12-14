# Benchmarks

Oriel measured against Laravel, FastAPI and Next.js on the same five routes, each stack run the way it is deployed.
Not packed, not run in CI: it needs PHP, Python and a quiet machine, and its numbers only compare on one machine.

| Route | Answers |
| --- | --- |
| `GET /plaintext` | `Hello, World!` as text |
| `GET /json` | `{"message":"Hello, World!"}` |
| `GET /db` | one row of `items` by a random id (1–10,000) as JSON; `?id=` picks one |
| `GET /page` | an HTML page through the web middleware, counting `visits` in the session |
| `GET /rows` | rows 1–20 of `items` as an HTML list, through the web middleware |

`/plaintext`, `/json` and `/db` run without sessions or cookies. `/page` is measured for returning visitors (64 of
them by default, `--visitors=<n>`: each one's first request gives its cookies, and the requests take the visitors in
turn, so no one session is shared by every connection) and for a new one (no cookie).

Sessions are in the database for Oriel and Laravel, as their installers set them; `--session=cookie` runs both on
their cookie session driver instead, as FastAPI and Next.js keep theirs, and marks those results `cookie session`.

| Stack | Setup |
| --- | --- |
| Oriel | the skeleton (`scripts/kit.mjs base`) against this repository's packs; `node --import tsx public/index.ts`, production |
| Oriel, every core (`--stacks=oriel-workers`) | the same app, `node oriel serve --workers=auto` (`BENCH_ORIEL_WORKERS` sets another count); its results count as Oriel's on all processes |
| Oriel on Bun (`--stacks=oriel-bun`) | the same app, `bun public/index.ts`, one process; its results carry `runtime: 'bun'`, and the tables show it |
| Laravel | `composer create-project laravel/laravel`; nginx and PHP-FPM (32 static workers), OPcache, `php artisan optimize`, production |
| FastAPI | uvicorn with 16 workers, Jinja2, Starlette's session middleware, SQLAlchemy on asyncpg |
| Next.js | `create-next-app`; `next build` and `next start`, `pg`, the session in an `iron-session` cookie |

Each stack runs on PostgreSQL, with a database of its own (`bench_<stack>`). Oriel and Laravel also run on their
installers' defaults: SQLite, with sessions and cache in the database.

## Running

Install the tools: `brew install wrk nginx` (don't start nginx as a service), PHP 8.4 with PHP-FPM and Composer,
[uv](https://docs.astral.sh/uv/), and a local PostgreSQL. Then, with the PostgreSQL URL on the command line only:

```sh
BENCH_PG_URL=postgres://user:pass@127.0.0.1:5432/postgres node bench/run.mjs --setup
```

The apps go in `.bench-work/`. Each route gets a 5 s warm-up, then three 15 s runs of `wrk -t8 -c64`, and the median
run is kept. A run with any error fails; an answer slower than 10 s counts as one (`--timeout`). Before its load, each stack must answer every route's content, a 404 without
a stack trace, and `Visits: 2` for a returning visitor. Results: `.bench-work/results/results.md` and `results.json`.

`--setup` sets every stack up again; `--setup=oriel` (or a list, `--setup=oriel,next`) only those, so Oriel can be
packed from the working tree while the other stacks keep the apps and versions measured before. A stack whose folder in
`.bench-work/` is missing is set up either way.

## Profiling

`node bench/profile.mjs <file.cpuprofile>` summarizes a CPU profile taken with `NODE_OPTIONS="--cpu-prof"`.

`node bench/profile-run.mjs` profiles Oriel alone under load: per database and route, a 3 s warm-up and one 15 s run of
`wrk -t8 -c64` with the server under `--cpu-prof`, the profile kept as `<db>-<route>.cpuprofile` and summarized in
`summaries.md` (in `.bench-work/profiles`, or `--out=<dir>`). It takes `--setup`, `--db=pg|sqlite|both` and
`--routes=…`, and the PostgreSQL URL as `run.mjs` does.

`node bench/callers.mjs <file.cpuprofile> <function> [depth]` shows where one function's time comes from: its self
time by call path, `depth` frames up.

Ports: Oriel 8701, Laravel 8702 (PHP-FPM 9101), FastAPI 8703, Next.js 8704.
