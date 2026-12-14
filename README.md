# Oriel

A Laravel-style, full-stack TypeScript framework for Node.js and Bun: routing, models, queues, mail, validation and
authentication, designed together as one typed toolkit.

[Documentation](https://orieljs.vercel.app/docs) · [News](https://orieljs.vercel.app/news) ·
[Oriel for Laravel developers](https://orieljs.vercel.app/docs/laravel)

> [!NOTE]
> Oriel is in beta. A release can still change how something works; the
> [upgrade guide](https://orieljs.vercel.app/docs/upgrade) lists every change. New apps pin their exact version.

## Create an app

You need Node 22 or later, or Bun 1.2 or later. A new app uses SQLite, so there is no database server to set up.

```sh
npm create @orieljs@latest blog
```

Choose Inertia pages in React, Vue, Svelte, Solid or Angular, server-driven Live components, or a JSON API. The kits with
pages come with registration, login, password reset and two-factor login. See
[Installation](https://orieljs.vercel.app/docs/installation).

## What it looks like

```ts title="routes/web.ts"
import { Route } from '@orieljs/framework'
import { PostController } from '../app/Http/Controllers/PostController'

Route.get('/posts/{post}', [PostController, 'show']).name('posts.show')
Route.post('/posts', [PostController, 'store']).middleware('auth').name('posts.store')
```

```ts title="app/Http/Controllers/PostController.ts"
import { inertia, redirect, request } from '@orieljs/framework'
import { Post } from '../../Models/Post'
import { Controller } from './Controller'

export class PostController extends Controller {
  show(post: Post) {
    return inertia('Posts/Show', { post })
  }

  async store() {
    const data = await request().validate({ title: 'required|string|max:255', body: 'required|string' })
    const post = await Post.create(data)

    return redirect().route('posts.show', { post: post.id })
  }
}
```

## This repository

Each folder in `src/Oriel/` is a component, published as its own `@orieljs/<component>` package. `@orieljs/framework`
puts them together, and it is the one an app installs. The guides on the website are the Markdown files in `docs/`.

## Contributing

Bug reports, ideas and pull requests are welcome: [CONTRIBUTING.md](CONTRIBUTING.md) explains how to run the tests and
what a pull request needs. Please report a security problem privately, as [SECURITY.md](SECURITY.md) describes.

## License

Oriel is open-source software under the Apache License 2.0 (Apache-2.0; see [LICENSE](LICENSE) and [NOTICE](NOTICE)). The
Oriel name and logo are trademarks; see [TRADEMARKS.md](TRADEMARKS.md).
