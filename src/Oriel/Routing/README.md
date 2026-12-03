# @orieljs/routing

The Oriel router: it maps a URL and an HTTP method to a closure or a controller action, as Laravel's routing. It is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/routing` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="routes/web.ts"
import { Route, view } from '@orieljs/framework'
import { PostController } from '../app/Http/Controllers/PostController'

Route.get('/', () => view('welcome')).name('home')

Route.middleware(['auth', 'verified']).group(() => {
  Route.get('/posts', [PostController, 'index']).name('posts.index')
  Route.get('/posts/{post}', [PostController, 'show']).name('posts.show')
  Route.post('/posts', [PostController, 'store']).middleware('throttle:10,1')
})
```

`Route` has a method for each HTTP verb, plus `match()`, `any()`, `redirect()`, `view()`, `inertia()`, `resource()` and `fallback()`. A route takes a `name()`, `middleware()` and parameter constraints with `where()`, and groups share `middleware()`, `prefix()`, `name()` or `controller()`. A parameter named after a model, like `{post}`, receives the model, and `route('posts.show', post)` builds its URL.

Documentation: https://orieljs.vercel.app/docs/routing

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
