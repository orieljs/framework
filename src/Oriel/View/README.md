# @orieljs/view

Server-rendered views for Oriel, written in TSX: a view is a function component that returns HTML, where Laravel uses Blade. It is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/view` is also published on its own.

```bash
npm install @orieljs/framework
```

```tsx title="resources/views/posts/index.tsx"
import type { Post } from '../../../app/Models/Post'

export default function Index({ posts }: { posts: Post[] }) {
  return (
    <ul>
      {posts.map((post) => (
        <li>
          <a href={`/posts/${post.slug}`}>{post.title}</a>
        </li>
      ))}
    </ul>
  )
}
```

`view('posts.index', { posts })` renders `resources/views/posts/index.tsx` from a route or a controller. Text is escaped unless it is wrapped in `raw()`. `View.share()` and `View.composer()` add data to views, and `csrfField()` and `methodField()` write a form's hidden fields.

Documentation: https://orieljs.vercel.app/docs/views

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
