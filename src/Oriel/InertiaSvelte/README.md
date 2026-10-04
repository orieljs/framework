# @orieljs/inertia-svelte

The Oriel Svelte 5 adapter for Inertia: the official `@inertiajs/svelte` 3.7 adapter, re-exported with typed pages and Oriel route helpers. Apps load it through `oriel({ input, framework })` from `@orieljs/vite`.

```bash
npm install @orieljs/inertia-svelte svelte
```

```ts
// resources/js/app.ts
import { createInertiaApp } from '@orieljs/inertia-svelte'

createInertiaApp({ pages: './pages' })
```

```svelte
<!-- resources/js/pages/Posts/Index.svelte -->
<script lang="ts">
  import { usePage } from '@orieljs/inertia-svelte'

  const page = usePage<'Posts/Index'>()
</script>

<p>{page.props.posts.length} posts</p>
```

It adds a typed `usePage<N>()` and `page` (props, shared props and errors come from the generated page types), `route()`, `hasRoute()`, `currentRoute()` and `isCurrentRoute()`, and a `./server` export for server-side rendering.

Known limitations:

- Precognition (`useForm().validate()`, `withPrecognition`) is exported by the official adapter, but Oriel has no Precognition middleware yet.
- `currentRoute()` and `isCurrentRoute()` return nothing during server-side rendering (there is no `location`), so do not use them for markup that must hydrate identically.
- There is no `Head` component; use `<svelte:head>`.

Status: early alpha. APIs will change.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see [`TRADEMARKS.md`](https://github.com/orieljs/framework/blob/main/TRADEMARKS.md).

Website: https://orieljs.vercel.app
