import type { Environment } from 'vitest/runtime'

/**
 * Node globals, client transforms: framework plugins (Vue, Svelte, Solid) compile components for the browser,
 * while the Oriel server in the same process keeps Node's fetch, Request and Response. browser.ts installs the DOM.
 */
export default {
  name: 'oriel-browser',
  viteEnvironment: 'client',
  setup() {
    return { teardown() {} }
  },
} satisfies Environment
