# @orieljs/inertia-angular

The Oriel Angular adapter for Inertia. It is Oriel's own adapter, built on `@inertiajs/core`, with signals, a typed `usePage` and Oriel route helpers. Apps load it through `oriel({ input, framework })` from `@orieljs/vite`.

```bash
npm install @orieljs/inertia-angular @orieljs/inertia-client @angular/core @angular/common @angular/platform-browser
```

```ts title="resources/js/app.ts"
import { createInertiaApp } from '@orieljs/inertia-angular'

createInertiaApp({ pages: './pages' })
```

```ts title="resources/js/pages/Posts/Index.component.ts"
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

It provides `createInertiaApp`; the `oLink`, `oDeferred` and `oWhenVisible` directives (`Link`, `Deferred`, `WhenVisible`); `form[oForm]` (`Form`), `<o-head>` (`Head`) and `<o-infinite-scroll>` (`InfiniteScroll`); `useForm`, `usePoll`, `usePrefetch`, `useRemember`, `router` and `usePage`, which returns a signal typed by the generated page types. `route()`, `hasRoute()`, `currentRoute()` and `isCurrentRoute()` are re-exported.

`oLink` takes Inertia's visit options and callbacks under their usual names (`[preserveScroll]`, `[onSuccess]`, `[onBefore]`, …). Pass callbacks as arrow-function properties (`readonly saved = (page: Page) => …`): a method passed by reference loses `this`.

`<o-head title="Posts">` sets the page title and copies the tags inside it into `<head>`; a tag with a `head-key` replaces a layout's tag with the same key. `createInertiaApp({ title })` formats every title set through `<o-head>` or Angular's `Title`, as Inertia's title callback does; an app's own `Title` provider turns that off for `Title.setTitle()`.

Known limitations:

- No server-side rendering.
- Its forms (`useForm` and `form[oForm]`) have no Precognition.
- No `useHttp` yet.
- Once a page uses `<o-head>`, set titles through it: a later `Title.setTitle()` is overwritten. Its tags also stay in `<body>`, inside the hidden `<o-head>`, and it can't add `<script>` or `<style>` tags, which Angular removes from templates.
- Angular code needs its own tsconfig (for example `resources/js/tsconfig.json`, with the DOM lib) that sets `experimentalDecorators` and `useDefineForClassFields: false`; the app's main tsconfig keeps standard decorators, which Live uses.
- Vitest page tests must `import '@angular/compiler'` before anything else, and can provide `INERTIA_PAGE` with a signal.
- `useForm` copies the objects along a dotted path on each write (`setData('items.1.name', value)`), so track form array rows by `$index` or a stable id, not by the item: `track item` would recreate the row, losing input focus.

Documentation: https://orieljs.vercel.app/docs/inertia

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
