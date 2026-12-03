# @orieljs/support

The helpers the rest of Oriel is built on: `Str`, `Arr`, service providers, facades and global helpers, as Laravel's `Illuminate\Support`. It is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/support` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Support/posts.ts"
import { Str, collect } from '@orieljs/framework'
import type { Post } from '../Models/Post'

export function card(post: Post) {
  return {
    title: Str.of(post.title).trim().title().toString(),
    excerpt: Str.limit(post.body, 120),
    url: `/posts/${Str.slug(post.title)}`,
  }
}

export function authorIds(posts: Post[]): number[] {
  return collect(posts).pluck('author_id').unique().all()
}
```

`Str` has Laravel's string helpers (`slug()`, `limit()`, `plural()`, `uuid()`, …), and `Str.of()` chains them. `Arr` reads and writes nested values by dotted key (`get()`, `set()`, `has()`), flattens them with `dot()` and picks keys with `only()`. `ServiceProvider` and `facade()` are the base of every component, and the helpers are `app()`, `config()`, `collect()`, `now()`, the async `retry()`, `tap()`, `value()` and `__()`.

Documentation: https://orieljs.vercel.app/docs/helpers

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
