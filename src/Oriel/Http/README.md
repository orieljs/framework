# @orieljs/http

The HTTP layer of Oriel: the request, responses and redirects, the middleware kernel, the error handler and its error pages, and the server for Node and Bun. It is Oriel's counterpart of Laravel's HTTP layer. Http is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/http` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Http/Controllers/SearchController.ts"
import { request, response } from '@orieljs/framework'
import { Post } from '../../Models/Post'
import { Controller } from './Controller'

export class SearchController extends Controller {
  async index() {
    const term = request().input('q', '')
    const posts = await Post.whereLike('title', `%${term}%`).latest().get()
    return response().json({ term, posts }, 200, { 'Cache-Control': 'no-store' })
  }
}
```

`request()` is the current `IncomingRequest`, with `input()`, `string()`, `boolean()`, `integer()`, `only()`, `file()` and `header()`; `await request().user()` is the signed-in user, or `undefined` for a guest. `response()`, `redirect()` and `back()` build responses, and `abort()`, `abortIf()` and `abortUnless()` stop a request with an HTTP error. `await serve(app)` runs the app on Node or Bun.

Documentation: https://orieljs.vercel.app/docs/requests

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
