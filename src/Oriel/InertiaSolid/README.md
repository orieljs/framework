# @orieljs/inertia-solid

The Oriel Solid adapter for Inertia. It is Oriel's own adapter, built on `@inertiajs/core`, with typed pages and Oriel route helpers. Apps load it through `oriel({ input, framework })` from `@orieljs/vite`.

```bash
npm install @orieljs/inertia-solid solid-js
```

```tsx
// resources/js/app.tsx
import { createInertiaApp } from '@orieljs/inertia-solid'

createInertiaApp({ pages: './pages' })
```

```tsx
// resources/js/pages/Posts/Index.tsx
import { usePage } from '@orieljs/inertia-solid'

export default function Index() {
  const page = usePage<'Posts/Index'>()
  return <p>{page.props.posts.length} posts</p>
}
```

It provides `createInertiaApp`, `Link`, `Head`, `useForm`, `Deferred`, `WhenVisible`, `router` and a typed `usePage<N>()`, plus `route()`, `hasRoute()`, `currentRoute()` and `isCurrentRoute()`. A `./server` export renders pages on the server.

Known limitations:

- No `useRemember`, `usePoll`, `usePrefetch`, `useHttp`, `InfiniteScroll` or `<Form>` yet.
- Persistent layouts are set with `Page.layout = Layout`.
- `Deferred` and `WhenVisible` take top-level prop keys.
- `currentRoute()` and `isCurrentRoute()` return nothing during server-side rendering (there is no `location`), so do not use them for markup that must hydrate identically.
- `useForm` copies the objects along a dotted path on each write (`setData('items.1.name', value)`), so render form arrays with `<Index>`, not `<For>`: `<For>` keys rows by object and would recreate the row, losing input focus.

Status: early alpha. APIs will change.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see [`TRADEMARKS.md`](https://github.com/orieljs/framework/blob/main/TRADEMARKS.md).

Website: https://orieljs.vercel.app
