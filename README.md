# Oriel Framework

The engine behind [Oriel](../oriel), a Laravel-style full-stack TypeScript framework for Node.js and Bun.
Each folder in `src/Oriel/` is published as its own `@orieljs/<component>` package.

Documentation: https://orieljs.vercel.app/docs

    pnpm install && pnpm test

## Testing

Some tests need postgres, mysql or redis. Start them with `docker compose up -d` (see
`docker-compose.yml`), then copy `.env.testing.example` to `.env.testing` or export its variables
directly: `DB_PG_URL`, `DB_MYSQL_URL`, `REDIS_URL`.

A test that needs one of these services skips itself when the corresponding variable isn't set:

```ts
describe.skipIf(!process.env.DB_PG_URL)('postgres-backed behaviour', () => {
  // ...
})
```

SQLite and in-memory tests always run, with no service required. CI runs postgres, mysql and redis
as service containers on every job, so these tests always run there.

## Documentation

The guides at [orieljs.vercel.app/docs](https://orieljs.vercel.app/docs) are written here, one Markdown file per page in
`docs/`, with `docs/navigation.json` listing the sections and their pages. The site shows the docs of the latest
release, so a feature's docs change in the same commit as its code and go live with the next release.

Every `ts` and `tsx` block in them compiles against these packages: `pnpm docs:check` checks them, and CI runs it. A
block's title (```` ```ts title="routes/web.ts" ````) places it in a small app made of `docs/fixtures`; the lines
before a `// ---cut---` line are compiled but not shown, and `// @filename: <path>` there adds a file of that app. A
block without a title may use the framework's exports without importing them. Mark a block that shouldn't compile
` ```ts nocheck `.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.
