# @orieljs/database

The Oriel database layer: connections to SQLite, MySQL and PostgreSQL (install `mysql2` or `pg` for those two), the query builder, Eloquent models with relations, migrations, seeders and factories. It follows Laravel's `Illuminate\Database`. Database is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/database` is also published on its own.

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

Status: early alpha. APIs will change.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
