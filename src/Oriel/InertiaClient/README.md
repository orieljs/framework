# @orieljs/inertia-client

The browser core that Oriel's Inertia adapters share: typed page props, `route()` and the route table, the form helper and the adapter contract, on top of `@inertiajs/core` 3.7. Each adapter (`@orieljs/inertia-react`, `@orieljs/inertia-vue`, `@orieljs/inertia-svelte`, `@orieljs/inertia-solid` and `@orieljs/inertia-angular`) depends on it and re-exports its helpers. Apps install it beside their adapter, as the starter kits do: the route table and page types that `oriel route:types` and `oriel inertia:types` write import it by name.

```bash
npm install @orieljs/inertia-client @orieljs/inertia-react react react-dom
```

```tsx title="resources/js/components/DeletePostButton.tsx"
import { route, router } from '@orieljs/inertia-react'

export function DeletePostButton({ id }: { id: number }) {
  return (
    <button type="button" onClick={() => router.delete(route('posts.destroy', id))}>
      Delete
    </button>
  )
}
```

`route(name, parameters)` builds a URL from the table that `oriel route:types` generates, and `hasRoute()`, `currentRoute()` and `isCurrentRoute()` read it. The `Pages` and `SharedProps` types, filled in by `oriel inertia:types`, type `usePage<N>()` in every adapter. `createForm()` is the form helper the Solid and Angular adapters wrap.

Documentation: https://orieljs.vercel.app/docs/inertia

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
