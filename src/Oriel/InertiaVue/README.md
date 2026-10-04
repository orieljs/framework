# @orieljs/inertia-vue

The Oriel Vue adapter for Inertia: the official `@inertiajs/vue3` 3.7 adapter, re-exported with typed pages and Oriel route helpers. Apps load it through `oriel({ input, framework })` from `@orieljs/vite`.

```bash
npm install @orieljs/inertia-vue vue
```

```ts
// resources/js/app.ts
import { createInertiaApp } from '@orieljs/inertia-vue'

createInertiaApp({ pages: './pages' })
```

```vue
<!-- resources/js/pages/Posts/Index.vue -->
<script setup lang="ts">
import { usePage } from '@orieljs/inertia-vue'

const page = usePage<'Posts/Index'>()
</script>

<template>
  <p>{{ page.props.posts.length }} posts</p>
</template>
```

It adds a typed `usePage<N>()` (props, shared props and errors come from the generated page types), `route()`, `hasRoute()`, `currentRoute()` and `isCurrentRoute()`, and a `./server` export for server-side rendering.

Known limitations:

- Precognition (`useForm().validate()`, `withPrecognition`) is exported by the official adapter, but Oriel has no Precognition middleware yet.
- `currentRoute()` and `isCurrentRoute()` return nothing during server-side rendering (there is no `location`), so do not use them for markup that must hydrate identically.

Status: early alpha. APIs will change.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see [`TRADEMARKS.md`](https://github.com/orieljs/framework/blob/main/TRADEMARKS.md).

Website: https://orieljs.vercel.app
