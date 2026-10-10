# @orieljs/inertia-angular

The Oriel Angular adapter for Inertia. It is Oriel's own adapter, built on `@inertiajs/core`, with signals, a typed `usePage` and Oriel route helpers. Apps load it through `oriel({ input, framework })` from `@orieljs/vite`.

```bash
npm install @orieljs/inertia-angular @angular/core @angular/common @angular/platform-browser
```

```ts
// resources/js/app.ts
import { createInertiaApp } from '@orieljs/inertia-angular'

createInertiaApp({ pages: './pages' })
```

```ts
// resources/js/pages/Posts/Index.component.ts
import { Component } from '@angular/core'
import { usePage } from '@orieljs/inertia-angular'

@Component({
  selector: 'posts-index',
  template: `<p>{{ page().props.posts.length }} posts</p>`,
})
export default class Index {
  readonly page = usePage<'Posts/Index'>()
}
```

It provides `createInertiaApp`, the `oLink`, `oDeferred` and `oWhenVisible` directives (`Link`, `Deferred`, `WhenVisible`), `useForm`, `router` and `usePage`, which returns a signal typed by the generated page types. `route()`, `hasRoute()`, `currentRoute()` and `isCurrentRoute()` are re-exported.

`oLink` takes Inertia's visit options and callbacks under their usual names (`[preserveScroll]`, `[onSuccess]`, `[onBefore]`, …). Pass callbacks as arrow-function properties (`readonly saved = (page: Page) => …`): a method passed by reference loses `this`.

Known limitations:

- No server-side rendering.
- No `Head`; use Angular's `Title` and `Meta`. `createInertiaApp({ title })` formats every title set through `Title`, as Inertia's title callback does; an app's own `Title` provider turns it off.
- Angular code needs its own tsconfig (for example `resources/js/tsconfig.json`, with the DOM lib) that sets `experimentalDecorators` and `useDefineForClassFields: false`; the app's main tsconfig keeps standard decorators, which Live uses.
- Vitest page tests must `import '@angular/compiler'` before anything else, and can provide `INERTIA_PAGE` with a signal.
- `useForm` copies the objects along a dotted path on each write (`setData('items.1.name', value)`), so track form array rows by `$index` or a stable id, not by the item: `track item` would recreate the row, losing input focus.

Status: early alpha. APIs will change.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see [`TRADEMARKS.md`](https://github.com/orieljs/framework/blob/main/TRADEMARKS.md).

Website: https://orieljs.vercel.app
