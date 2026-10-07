import type { FrameworkConfig } from '@inertiajs/vite'

/**
 * The SSR server's options: the port comes from INERTIA_SSR_PORT, which `oriel inertia:start-ssr` sets from
 * inertia.ssr.url (13714 without it). Options given to @inertiajs/vite's own ssr setting come after it and win.
 */
const serverOptions = (options: string): string =>
  `{ port: Number(process.env.INERTIA_SSR_PORT || 13714)${options === '' ? '' : `, ...${options.replace(/^,\s*/, '')}`} }`

/**
 * Each render runs with its page's URL in an AsyncLocalStorage that @orieljs/inertia-client reads (there is no
 * window.location on the server), so currentRoute() and isCurrentRoute() give the server the browser's answer.
 */
const RENDERING_URL = `
import { AsyncLocalStorage } from 'node:async_hooks'

const rendering = new AsyncLocalStorage()
globalThis[Symbol.for('oriel:inertia.rendering-url')] = () => rendering.getStore()
`

/** The server bootstrap @inertiajs/vite puts around `createInertiaApp()` in the SSR entry, for a renderer-based adapter. */
const rendererSsr =
  (pkg: string, renderer: string): NonNullable<FrameworkConfig['ssr']> =>
  (configureCall, options) => `
import createServer from '${pkg}/server'
import ${renderer}
${RENDERING_URL}
const render = await ${configureCall}

const renderPage = (page) => rendering.run(page.url, () => render(page, renderToString))

if (import.meta.env.PROD) {
  createServer(renderPage, ${serverOptions(options)})
}

export default renderPage
`

/**
 * The Oriel adapters, registered with @inertiajs/vite (which finds the framework by the package `createInertiaApp`
 * is imported from): the `pages` shorthand gets each adapter's page extensions, and the SSR entry its server bootstrap.
 */
export const ORIEL_INERTIA_FRAMEWORKS: FrameworkConfig[] = [
  {
    package: '@orieljs/inertia-react',
    extensions: ['.tsx', '.jsx'],
    extractDefault: true,
    ssr: rendererSsr('@orieljs/inertia-react', "{ renderToString } from 'react-dom/server'"),
  },
  {
    package: '@orieljs/inertia-vue',
    extensions: ['.vue'],
    extractDefault: true,
    ssr: rendererSsr('@orieljs/inertia-vue', "{ renderToString } from 'vue/server-renderer'"),
  },
  {
    package: '@orieljs/inertia-svelte',
    extensions: ['.svelte'],
    // A Svelte page module is the component's module itself (the adapter reads its default export).
    extractDefault: false,
    ssr: rendererSsr('@orieljs/inertia-svelte', "{ render as renderToString } from 'svelte/server'"),
  },
  {
    package: '@orieljs/inertia-solid',
    extensions: ['.tsx', '.jsx'],
    extractDefault: true,
    // Solid's createInertiaApp renders to a string itself on the server: no renderer argument.
    ssr: (configureCall, options) => `
import createServer from '@orieljs/inertia-solid/server'
${RENDERING_URL}
const render = await ${configureCall}

const renderPage = (page) => rendering.run(page.url, () => render(page))

if (import.meta.env.PROD) {
  createServer(renderPage, ${serverOptions(options)})
}

export default renderPage
`,
  },
  {
    // No SSR: the Oriel plugin turns it off for Angular.
    package: '@orieljs/inertia-angular',
    extensions: ['.component.ts'],
    extractDefault: true,
  },
]
