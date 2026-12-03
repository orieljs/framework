# @orieljs/cache

The Oriel cache: array, memory, file, database and Redis stores behind one API, with atomic locks and a rate limiter. It follows Laravel's `Illuminate\Cache`. Cache is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/cache` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Http/Controllers/StatsController.ts"
import { Cache } from '@orieljs/framework'
import { Post } from '../../Models/Post'
import { Controller } from './Controller'

export class StatsController extends Controller {
  async index() {
    const posts = await Cache.remember('stats.posts', 600, () => Post.count())

    return { posts }
  }
}
```

The `Cache` facade and the `cache()` helper offer `get()`, `put()`, `remember()`, `forget()`, `increment()` and `lock()`, and `Cache.store('redis')` picks a store by name. `RateLimiter` counts hits per key in the default store, or in the one `cache.limiter` names.

Documentation: https://orieljs.vercel.app/docs/cache

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
