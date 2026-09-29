# Oriel Framework

The engine behind [Oriel](../oriel), a Laravel-style full-stack TypeScript framework for Node.js and Bun.
Each folder in `src/Oriel/` is published as its own `@orieljs/<component>` package.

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

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.
