# Contributing to Oriel

Thank you for helping. This page explains how to report a bug, run the tests and send a pull request.

## Bugs and ideas

[Open an issue](https://github.com/orieljs/framework/issues/new/choose). For a bug, the most useful thing you can add is
the smallest code that shows it. Before you build a new feature, open an issue first, so we can agree on it before you
spend the time.

A security problem goes to us privately: see [SECURITY.md](SECURITY.md).

## Setting up

You need Node 22 or later, and [pnpm](https://pnpm.io) 10 or later, which switches to the version the repository uses by
itself. Bun is needed only for the tests on Bun.

```sh
git clone https://github.com/orieljs/framework.git
cd framework
pnpm install
pnpm test
```

The whole suite takes a few minutes. Name a folder or a file to run less of it, and limit the workers if your computer
gets slow:

```sh
pnpm vitest run tests/Cache --maxWorkers=2
```

### Tests that need a database

Tests that need PostgreSQL, MySQL or Redis skip themselves until you give them one. With Docker:

```sh
docker compose up -d
cp .env.testing.example .env.testing
```

The tests read `.env.testing`. To use your own servers, put their addresses there or in your environment: `DB_PG_URL`,
`DB_MYSQL_URL` and `REDIS_URL`. The tests create and drop tables, so point them at a database you can lose.

A few tests drive a browser, and skip themselves without one. `pnpm exec playwright install chromium` installs it.

## How the code is arranged

- `src/Oriel/<Component>` is one package, and `tests/<Component>` holds its tests.
- A component imports only contracts, the container, support and collections, never another component. They meet through
  the interfaces in `src/Oriel/Contracts`. `pnpm lint` checks this. The exceptions are `Foundation`, `Framework` and
  `Testing`, which put the components together.
- `src/Oriel/CreateApp/templates` holds the starter kits.
- `docs/` holds the guides on the website.

Oriel follows Laravel: when you wonder what a method should do or be called, Laravel's answer is the starting point. Where
TypeScript makes a better one possible, say why in the pull request.

## Documentation

`docs/navigation.json` lists the sections and their pages. The website shows the docs of the latest release, so change a
feature's page in the same pull request as its code.

Every `ts` and `tsx` block in the docs is compiled against the packages, by `pnpm docs:check`:

- A title (```` ```ts title="routes/web.ts" ````) places the block in a small app made of `docs/fixtures`.
- Lines before `// ---cut---` are compiled but not shown, and `// @filename: <path>` there adds a file to that app.
- A block without a title can use the framework's exports without importing them.
- ```` ```ts nocheck ```` marks a block that shouldn't compile.

## Sending a pull request

1. Keep it to one change.
2. Add a test that fails without your change.
3. Update the docs if the change is one an app would notice.
4. Run the checks:

   ```sh
   pnpm lint
   pnpm typecheck
   pnpm docs:check
   pnpm test
   ```

   CI also runs the tests on Bun (`pnpm test:bun`) and builds every package.
5. Say in the description what changes for someone's app, if anything. We write the release notes from it.

By sending a contribution you agree to license it under the [Apache License 2.0](LICENSE), as its section 5 describes.
