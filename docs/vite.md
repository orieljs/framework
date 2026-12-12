# Asset bundling (Vite)

Vite bundles your pages' scripts and styles. While you work, it serves them and updates them in the browser as you
edit them; for production, it builds them into `public/build`.

## Introduction

Oriel's Vite plugin, `oriel()` from `@orieljs/vite`, connects Vite and your app, as Laravel's `laravel-vite-plugin`
does: your views load the right files with `vite()`, from the dev server while it runs and from the build otherwise.

Every starter kit except the API kit has Vite set up. The API kit has no pages, so it has no `vite.config.ts` and no
`dev` or `build` script.

## Installation and setup

### Installing Node

Vite runs on Node 22 or later, or Bun, as your app does.

### Installing Vite and the Oriel plugin

Every new app lists `vite` and `@orieljs/vite` in `package.json`, the API kit's too: its tests use them. To give an API
app pages, add a `vite.config.ts` as below, and `"dev": "vite"` and `"build": "vite build"` to its scripts.

### Configuring Vite

`vite.config.ts`, in your app's root, lists your entry points, the files your pages load:

```ts title="vite.config.ts"
import { oriel } from '@orieljs/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [oriel({ input: ['resources/css/app.css', 'resources/js/app.ts'] })],
})
```

An Inertia app names its framework, which loads that framework's Vite plugin (`@vitejs/plugin-react` for React), and
its server entry for SSR. The React kit's:

```ts title="vite.config.ts"
import { oriel } from '@orieljs/vite'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    tailwindcss(),
    oriel({ framework: 'react', input: ['resources/css/app.css', 'resources/js/app.tsx'], ssr: 'resources/js/ssr.tsx', obfuscate: true }),
  ],
})
```

`framework` is `'react'`, `'vue'`, `'svelte'`, `'solid'` or `'angular'`. The Live kit names none: its components render
on the server. The kits' `obfuscate: true` shortens the class names in the build
([Class name scrambling](#class-name-scrambling)).

| Option | What it is |
| --- | --- |
| `input` | The entry points |
| `framework` | The Inertia framework, whose Vite plugin it loads |
| `frameworkOptions` | Options for that plugin |
| `ssr` | The SSR entry, found by itself (`resources/js/ssr.tsx`) unless you name it; `false` turns SSR off |
| `inertia` | Options for `@inertiajs/vite`, or `false` to leave it out |
| `refresh` | The server files that reload the page when they change: `true` for the defaults, `false`, or your own globs |
| `types` | The generated page and route types: `true`, `false`, or `{ pages, routes, command }` |
| `publicDirectory`, `buildDirectory` | Where the build goes: `public` and `build` |
| `hotFile` | The file that tells your app the dev server is running: `public/hot` |
| `ssrOutputDirectory` | Where the SSR build goes: `bootstrap/ssr` |

### Loading your scripts and styles

`vite()` in a view writes the tags for your entry points:

```tsx title="resources/views/app.tsx"
import { vite } from '@orieljs/framework'

export default function App() {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        {vite(['resources/css/app.css', 'resources/js/app.ts'])}
      </head>
      <body>...</body>
    </html>
  )
}
```

While the dev server runs, the tags point at it. Otherwise they point at the built files, with the scripts and styles
they import preloaded. Each script and stylesheet tag carries `data-navigate-track`, so Live's `o:navigate` loads a page
in full when it names a new build's files; `useScriptTagAttributes({ 'data-navigate-track': false })` leaves it off the
script tags, and `useStyleTagAttributes({ 'data-navigate-track': false })` off the stylesheets. A file that isn't in the
build throws a `ViteError`: "Unable to locate file in Vite manifest: resources/js/app.ts.".

A React app also needs `viteReactRefresh()` before `vite()`, so that React's fast refresh works while you work:

```tsx
const head = (
  <head>
    {viteReactRefresh()}
    {vite(['resources/css/app.css', 'resources/js/app.tsx'])}
  </head>
)
```

## Running Vite

`npm run dev` starts the dev server, and `npm run build` builds your assets for production:

```sh
npm run dev

npm run build
```

Run your app's server next to the dev server, in a second terminal: `node oriel serve --watch`.
[Running your application](installation.md#running-your-application) explains how the two work together.

The kits with SSR build twice, `vite build && vite build --ssr`: the browser's bundle into `public/build`, and the
server's into `bootstrap/ssr`.

While the dev server runs, it writes its URL to `public/hot`, and deletes the file when it stops. Don't deploy that
file: while it exists, your pages load their assets from a dev server that isn't there.

## Working with JavaScript

### Aliases

`@` is `resources/js`, so you can import `@/components/Button` from anywhere in your scripts.

### Inertia

The plugin loads `@inertiajs/vite`, which finds your pages in `resources/js/pages` and builds the SSR bundle. The
[Inertia](inertia.md) page covers the rest.

### Generated types

In an Inertia app, the plugin writes your pages' prop types to `resources/js/oriel/pages.d.ts` and runs
`oriel route:types`, which writes the route table behind `route()` in your pages. It runs both when Vite starts, and
again while `npm run dev` runs: the page types when a file in `app` or `routes` changes, the route types when one in
`routes` or `app/Http/Controllers` does. `types: false` turns it off, and `types: { routes: false }` keeps the page
types only.

### Environment variables

Vite gives your scripts the variables in `.env` that start with `VITE_`, and only those:

```sh
VITE_SENTRY_DSN_PUBLIC=https://example.com
```

```ts nocheck
const dsn = import.meta.env.VITE_SENTRY_DSN_PUBLIC
```

> [!WARNING]
> Every `VITE_` variable ends up in the scripts anyone can download. Keep your secrets in other variables.

## Working with stylesheets

Give your CSS file to `input`, or import it from a script, and Vite processes it: the kits' `resources/css/app.css` is
built with Tailwind CSS, through `@tailwindcss/vite`. Vite's own CSS features, such as PostCSS and CSS modules, work as
its documentation describes.

## Class name scrambling

A production build can give your classes short, meaningless names: `items-center` becomes something like `k3vq` in the
built CSS, in your scripts, and in the HTML Oriel sends, so your pages give nothing away about how they are styled.
Every starter kit turns it on; `npm run dev` and your tests keep the names you wrote.

```ts title="vite.config.ts"
import { oriel } from '@orieljs/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [oriel({ input: ['resources/css/app.css', 'resources/js/app.ts'], obfuscate: true })],
})
```

`npm run build` writes the names it chose to `bootstrap/cache/classes.json`, out of `public/`, where anyone could
download them and read your class names back. The SSR build reads them, so it runs after the client build, as the
kits' `build` script does. Oriel reads them too, and renames the classes in every HTML page it sends: your views,
Inertia's server-rendered pages, and Live's components and their updates, with Live's `o:loading-class` and
`o:offline-class`. Deploy `bootstrap/cache/classes.json` with your built assets: in production each server process
checks it at most once a second, so a new build's names are picked up within a second, without a restart. While
`npm run dev` runs (`public/hot` exists), and while your tests run, Oriel renames nothing.

A class keeps the same short name from one build to the next, so a script that didn't change keeps its contents and
its file name, and the browser's cached copy stays right.

### What gets renamed

In your scripts, the names in class positions: `class` and `className` props, properties named like `activeClass`,
`swatchClass` or `iconClasses`, `classList.add()` and its kin, `clsx()`, `cn()` and `classNames()`,
`el.className = …`, `setAttribute('class', …)`, the selectors you give `querySelector()`, `querySelectorAll()`,
`closest()` and `matches()`, and each framework's own forms: Vue's `:class`, Svelte's `class:` directives, Solid's
`classList`, Angular's `[class.name]`. A string anywhere else keeps its words, so `type: 'hidden'` is still a hidden
input, and a name your CSS doesn't define keeps its name.

In the HTML your views render, Oriel renames the `class` attributes, and Alpine's too: the names in a `:class` or
`x-bind:class` expression (in its strings and as the keys of an object) and the class lists of `x-transition:enter`,
`-start`, `-end` and their `leave` forms. In a template literal, its whole words and the strings inside each `${…}` are
renamed. A string an expression compares, `tab === 'hidden'`, keeps its words, and so does a class a function returns.
A class glued to a `${…}`, `` `text-${tone}` ``, can't be renamed: the build lists it, like the classes below.

The build follows a class value back to its strings when they're in the same file: a variable, a list you join
yourself, a value standing alone in a template, a function's result, a table of classes, and a memo or a ref:

```tsx
declare const wide: boolean, active: boolean, size: 'sm' | 'lg', className: string
declare function useMemo<T>(make: () => T, deps: unknown[]): T
// ---cut---
const sizes = { sm: 'text-sm', lg: 'text-lg' }
const classes = [wide ? 'window-wide' : 'window', className].filter(Boolean).join(' ')
const tone = useMemo(() => (active ? 'text-accent' : 'text-body'), [active])

const views = [
  <div className={classes} />,
  <p className={`${sizes[size]} ${tone}`} />,
  <NavLink className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')} />,
]
// ---cut-after---
declare function NavLink(props: { className: (state: { isActive: boolean }) => string }): null
```

Vue's `computed()` and `ref()`, Svelte's `$derived` and Solid's `createMemo()` count as memos, and a variable named
like `buttonClass` or `classes` holds classes wherever it's used.

Your dependencies keep their class names, and so do the classes their style sheets define, so a library's markup
always matches its CSS, whether you import it from a script, `@import` it from your own CSS, or the library injects it. CSS modules' names are hashed already, and
stay as Vite wrote them. `dark` is never renamed: the kits' appearance script sets it before the page draws.

### Classes the build can't rename

A class built from pieces at run time can't be renamed: `` `btn-${variant}` `` asks for `btn-primary`, which the
built CSS calls something else. Nor can a class made by code the build can't follow, such as a function from another
file given strings. And a string that reads like your class names but sits outside any class value may be one of them,
used where the build doesn't look. The build lists each one it finds, with its file and line:

```text
Scrambling can't rename these class names, so they'd lose their styles. Write each whole name where a class goes …
  resources/js/components/Button.tsx:12: `btn-${variant}` builds a class name from pieces
  resources/js/components/Badge.tsx:8: tone("badge", kind) makes classes the build can't follow
  resources/js/styles.ts:3: 'card shadow-sm' reads like class names, outside any class value
```

Write the whole name where a class goes instead:

```ts
declare const button: { className: string }
declare const variant: 'primary' | 'danger'
// ---cut---
button.className = variant === 'danger' ? 'btn btn-danger' : 'btn btn-primary'

const variants = {
  primary: { label: 'Save', buttonClass: 'btn btn-primary' },
  danger: { label: 'Delete', buttonClass: 'btn btn-danger' },
}
```

Or keep those names as they are, with `keep`:

```ts
import { oriel } from '@orieljs/vite'
// ---cut---
oriel({ input: ['resources/css/app.css', 'resources/js/app.ts'], obfuscate: { keep: ['btn-primary', 'btn-danger'] } })
```

Two kinds of class names reach the browser without going through the build or the HTML Oriel renames: a class your
server code sends as data, such as an Inertia prop (`statusClass: 'text-green-600'`), and one an inline `<script>` in a
view adds. The production build reads your `app` and `routes` folders and your views' inline scripts for strings made of
your CSS's class names, and lists each one with its file and line:

```text
These class names reach the browser where scrambling can't rename them:
  The class "text-green-600" in app/Http/Controllers/OrderController.ts:14 is renamed in the CSS but not there. Add it to obfuscate.keep in vite.config.ts.
```

Add those names to `keep`, as above.

`keep` is also for a class something outside the build looks for, such as a script on another site. Browser tests
that run against a production build see the short names, so find elements by role, label or text, as Playwright
recommends, rather than by class.

### Turning it off

`obfuscate: false`, or no `obfuscate` at all, which is the default: the build keeps your class names, removes an
earlier build's `classes.json`, and Oriel sends your HTML as it is.

## Working with views and routes

### Processing static assets with Vite

An image your script imports is in the build, with a hashed name. `vite().asset()` gives its URL in a view; to have
images that no script imports built too, import them as a glob in your entry point:

```ts title="resources/js/app.ts"
import.meta.glob(['../images/**'])
```

```tsx
const logo = <img src={vite().asset('resources/images/logo.png')} alt="Logo" />
```

`vite().content('resources/css/mail.css')` gives a built file's contents, such as styles to put in a mail.

### Refreshing on save

When a view, a route file, a translation or a Live component changes, Vite reloads the page in the browser:

| Folder | Reloads |
| --- | --- |
| `resources/views/**` | Views |
| `routes/**` | Route files |
| `app/Live/**` | Live components |
| `lang/**`, `resources/lang/**` | Translations |

`refresh` takes your own list instead: `refresh: ['resources/views/**', 'app/Http/Controllers/**']`.

> [!NOTE]
> Vite reloads the page as soon as the file changes, often before `serve --watch` has restarted the server, and it
> doesn't reload again once the new server is up. After "Restarting server...", reload the page once more.

## Custom base URLs

To serve your built assets from another host, such as a CDN, set `ASSET_URL` in `.env`. The build reads it, so the
URLs inside your scripts and styles start with it:

```sh
ASSET_URL=https://cdn.example.com
```

The tags `vite()` writes, and `asset()`, use `app.asset_url`, which a new app's `config/app.ts` reads from `ASSET_URL`.
An app made before 0.1.0-alpha.16 adds the line:

```ts title="config/app.ts"
import { env } from '@orieljs/framework'

export default {
  // ...
  asset_url: env('ASSET_URL'),
}
```

## Disabling Vite in tests

A test that renders a page needs the build's manifest, unless Vite is off. `withoutVite()` makes `vite()` and
`viteReactRefresh()` write nothing for the rest of the test. The `TestCase` of the starter kits with pages calls it
for every test:

```ts title="tests/TestCase.ts"
import { TestCase as BaseTestCase } from '@orieljs/framework/testing'
import type { Application } from '@orieljs/framework'
import { afterEach, beforeEach } from 'vitest'
import { createApplication } from '../bootstrap/app'

export class TestCase extends BaseTestCase {
  static override hooks = { beforeEach, afterEach }

  override createApplication(): Promise<Application> {
    return createApplication()
  }

  override async setUp(): Promise<void> {
    await super.setUp()
    this.withoutVite()
  }
}
```

### Decorators in tests

Vitest transforms your TypeScript with Oxc, which leaves TC39 decorators, such as Live's `@On`, in place, and Node
can't run them yet. The `decorators()` plugin lowers them; a new app's `vitest.config.ts` has it:

```ts title="vitest.config.ts"
import { decorators } from '@orieljs/vite'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [decorators()],
})
```

## Server-side rendering (SSR)

`ssr` names the server entry of an Inertia app, and `vite build --ssr` builds it into `bootstrap/ssr`. While the dev
server runs, it renders the pages on the server itself. The Angular kit has no SSR. [Inertia
SSR](starter-kits.md#inertia-ssr) covers running the SSR server.

## Script and style tag attributes

### Content Security Policy (CSP) nonce

`vite().useCspNonce()` makes a nonce for the request, and the tags `vite()` writes carry it. Call it in a middleware,
and send the same nonce in your policy:

```ts title="app/Http/Middleware/AddContentSecurityPolicyHeaders.ts"
import { vite } from '@orieljs/framework'
import type { HttpRequest, HttpResponse, Middleware, Next } from '@orieljs/framework/contracts'

export class AddContentSecurityPolicyHeaders implements Middleware {
  async handle(request: HttpRequest, next: Next): Promise<HttpResponse | Response> {
    const nonce = vite().useCspNonce()

    const response = await next(request)

    response.headers.set('Content-Security-Policy', `script-src 'nonce-${nonce}'`)

    return response
  }
}
```

`vite().cspNonce()` gives the nonce, for your own inline scripts: `<script nonce={vite().cspNonce()}>`. The starter
kits' appearance script and welcome page use it. Each request has its own `vite()`, so the nonce stays in its request.

### Subresource Integrity (SRI)

When the manifest gives each file an `integrity` hash, such as one a plugin like `vite-plugin-manifest-sri` adds, the
tags carry it. `vite().useIntegrityKey('hash')` reads another key, and `useIntegrityKey(false)` leaves it out.

### Arbitrary attributes

`useScriptTagAttributes()` and `useStyleTagAttributes()` add attributes to the tags, as an object or a function of the
file:

```ts
vite().useScriptTagAttributes({ 'data-turbo-track': 'reload', async: true })

vite().useStyleTagAttributes((src) => (src === 'resources/css/app.css' ? { 'data-theme': 'main' } : {}))
```

A value of `true` writes a bare attribute, and `false` leaves the attribute out. `usePreloadTagAttributes(false)` drops
the preload tags.

## Advanced customization

`vite()` also has `useHotFile()`, `useBuildDirectory()`, `useManifestFilename()` and `createAssetPathsUsing()`, for a
build that isn't in the usual place. Set them in a middleware, as the nonce is, or pass the build folder to `vite()`:
`vite(['resources/js/admin.ts'], 'admin-build')`.

### Dev server CORS

Your pages, on your app's URL, load scripts from the dev server, on another port. The dev server lets your `APP_URL`,
`localhost` and any `.test` host load them. For another origin, set `server.cors` in `vite.config.ts`, as Vite's
documentation describes.
