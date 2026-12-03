# @orieljs/inertia-react

The Oriel React adapter for Inertia: the official `@inertiajs/react` 3.7 adapter, re-exported with typed pages and Oriel route helpers. Apps load it through `oriel({ input, framework })` from `@orieljs/vite`.

```bash
npm install @orieljs/inertia-react @orieljs/inertia-client react react-dom
```

```tsx title="resources/js/app.tsx"
import { createInertiaApp } from '@orieljs/inertia-react'

createInertiaApp({ pages: './pages' })
```

```tsx title="resources/js/pages/Posts/Index.tsx"
// @filename: resources/js/oriel/pages.d.ts
declare module '@orieljs/inertia-client' {
  interface Pages { 'Posts/Index': { posts: { id: number; title: string }[] } }
}
export {}
// ---cut---
import { usePage } from '@orieljs/inertia-react'

export default function Index() {
  const { props } = usePage<'Posts/Index'>()
  return <p>{props.posts.length} posts</p>
}
```

It adds a typed `usePage<N>()` (props, shared props and errors come from the generated page types), `route()`, `hasRoute()`, `currentRoute()` and `isCurrentRoute()`, and a `./server` export for server-side rendering. During server-side rendering `currentRoute()` and `isCurrentRoute()` read the URL of the page being rendered, so active links hydrate unchanged.

Precognition (`useForm('post', url, data).validate('title')`, `form.withPrecognition()`, `<Form>`'s `validate()`) works on routes with the `precognitive` middleware.

Documentation: https://orieljs.vercel.app/docs/inertia

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
