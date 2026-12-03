# @orieljs/inertia

The server side of Inertia for Oriel: `inertia()` responses, shared, deferred, optional and merged props, history encryption and server-side rendering. It follows `inertia-laravel` and speaks the Inertia protocol of the official clients. Inertia is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/inertia` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Http/Controllers/DashboardController.ts"
import { Inertia, inertia } from '@orieljs/framework'
import { Post } from '../../Models/Post'
import { Controller } from './Controller'

export class DashboardController extends Controller {
  async index() {
    return inertia('Dashboard', {
      latest: await Post.latest().limit(5).get(),
      drafts: Inertia.defer(() => Post.whereNull('published_at').get()),
    })
  }
}
```

`inertia(component, props)` renders a page. The `Inertia` facade has `share()`, `defer()`, `optional()`, `always()`, `merge()`, `once()`, `scroll()`, `flash()` and `location()`, and the app's `HandleInertiaRequests` middleware extends `InertiaMiddleware`. In the browser, pages are rendered by the adapters, such as `@orieljs/inertia-react`.

Documentation: https://orieljs.vercel.app/docs/inertia

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
