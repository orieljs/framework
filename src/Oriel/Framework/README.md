# @orieljs/framework

The Oriel framework: a Laravel-style, full-stack TypeScript framework for Node.js and Bun.

This package contains the whole framework in one install, the same way `laravel/framework` does.
Each component is also published on its own (`@orieljs/container`, `@orieljs/support`, …) for use outside an Oriel app.

```bash
npm install @orieljs/framework
```

```ts
import { Application } from '@orieljs/framework'
import { HttpKernel } from '@orieljs/framework/contracts'
```

`@orieljs/framework` exports the app-facing API (routing, models, the facades and helpers, Live), `/contracts` the
contracts and their container tokens, `/testing` the test helpers (`TestCase`, `RefreshDatabase`, the fakes and
`Live.test()`), and `/jsx-runtime` the TSX runtime that views use. PostgreSQL needs `pg` and MySQL `mysql2`, which are
optional peer dependencies. The package also carries the docs of its own version, as Markdown in `docs/`.

Documentation: https://orieljs.vercel.app/docs/installation

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
