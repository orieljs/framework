# @orieljs/database

The Oriel database layer: connections to SQLite, MySQL and PostgreSQL, the query builder, Eloquent models with relations, migrations, seeders and factories. It follows Laravel's `Illuminate\Database`. Database is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/database` is also published on its own.

In an app, the database driver is yours to install. A new app has `better-sqlite3`, for SQLite on Node; on Bun, SQLite is Bun's own `bun:sqlite`. Add `pg` for PostgreSQL or `mysql2` for MySQL. A connection whose driver isn't installed says so when it first connects: "The pgsql connection needs the pg package. Install it with: npm install pg". Installed on its own, `@orieljs/database` brings `pg` and `mysql2` with it, and needs `better-sqlite3` for SQLite on Node.

```bash
npm install @orieljs/framework
```

```ts title="app/Http/Controllers/FeedController.ts"
import { Post } from '../../Models/Post'
import { Controller } from './Controller'

export class FeedController extends Controller {
  async index() {
    return Post.whereNotNull('published_at')
      .with('author')
      .latest('published_at')
      .paginate(20)
  }
}
```

A model extends `Model`, and its static methods query its table: `where()` starts a query, and `find()`, `create()` and `paginate()` run one. `DB.table()` and `DB.transaction()` work without models, `Schema.create()` in a `Migration` builds tables, and `Seeder` and `Factory` fill them.

Documentation: https://orieljs.vercel.app/docs/database

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
