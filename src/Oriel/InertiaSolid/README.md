# @orieljs/inertia-solid

The Oriel Solid adapter for Inertia. It is Oriel's own adapter, built on `@inertiajs/core`, with typed pages and Oriel route helpers. Apps load it through `oriel({ input, framework })` from `@orieljs/vite`.

```bash
npm install @orieljs/inertia-solid @orieljs/inertia-client solid-js
```

```tsx title="resources/js/app.tsx"
import { createInertiaApp } from '@orieljs/inertia-solid'

createInertiaApp({ pages: './pages' })
```

```tsx title="resources/js/pages/Posts/Index.tsx"
// @filename: resources/js/oriel/pages.d.ts
declare module '@orieljs/inertia-client' {
  interface Pages { 'Posts/Index': { posts: { id: number; title: string }[] } }
}
export {}
// ---cut---
import { usePage } from '@orieljs/inertia-solid'

export default function Index() {
  const page = usePage<'Posts/Index'>()
  return <p>{page.props.posts.length} posts</p>
}
```

It provides `createInertiaApp`, `Link`, `Head`, `useForm`, `Form`, `Deferred`, `WhenVisible`, `InfiniteScroll`, `usePoll`, `usePrefetch`, `useRemember`, `router` and a typed `usePage<N>()`, plus `route()`, `hasRoute()`, `currentRoute()` and `isCurrentRoute()`. A `./server` export renders pages on the server. During server-side rendering `currentRoute()` and `isCurrentRoute()` read the URL of the page being rendered, so active links hydrate unchanged.

Known limitations:

- Its forms (`useForm` and `<Form>`) have no Precognition.
- No `useHttp` yet.
- Persistent layouts are set with `Page.layout = Layout`.
- `Deferred` and `WhenVisible` take top-level prop keys.
- `useForm` copies the objects along a dotted path on each write (`setData('items.1.name', value)`), so render form arrays with `<Index>`, not `<For>`: `<For>` keys rows by object and would recreate the row, losing input focus.

Documentation: https://orieljs.vercel.app/docs/inertia

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
