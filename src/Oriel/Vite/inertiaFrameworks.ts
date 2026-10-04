import type { FrameworkConfig } from '@inertiajs/vite'

/** The server bootstrap @inertiajs/vite puts around `createInertiaApp()` in the SSR entry, for a renderer-based adapter. */
const rendererSsr =
  (pkg: string, renderer: string): NonNullable<FrameworkConfig['ssr']> =>
  (configureCall, options) => `
import createServer from '${pkg}/server'
import ${renderer}

const render = await ${configureCall}

const renderPage = (page) => render(page, renderToString)

if (import.meta.env.PROD) {
  createServer(renderPage${options})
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

const render = await ${configureCall}

if (import.meta.env.PROD) {
  createServer(render${options})
}

export default render
`,
  },
  {
    // No SSR: the Oriel plugin turns it off for Angular.
    package: '@orieljs/inertia-angular',
    extensions: ['.component.ts'],
    extractDefault: true,
  },
]
