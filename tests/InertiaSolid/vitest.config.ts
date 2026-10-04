import { defineProject } from 'vitest/config'
import solid from 'vite-plugin-solid'
import { browserBuilds, conditions } from '../InertiaClient/conformance/projects.ts'

export default defineProject({
  root: import.meta.dirname,
  // ssr: true keeps the plugin from adding a global 'browser' condition; the output is hydratable DOM code.
  // Only this adapter's TSX is Solid JSX: the conformance app's root view is Oriel TSX.
  // hot: false: tests have no HMR, and solid-refresh would warn about the production build the alias picks.
  plugins: [solid({ ssr: true, hot: false, include: ['**/tests/InertiaSolid/**', '**/src/Oriel/InertiaSolid/**'] })],
  resolve: { conditions, alias: browserBuilds('solid-js') },
  ssr: { resolve: { conditions, externalConditions: ['oriel-source'] } },
  oxc: { jsx: { development: false } },
  test: {
    name: 'inertia-solid',
    include: ['**/*.test.{ts,tsx}'],
    environment: '../InertiaClient/conformance/environment.ts',
    server: { deps: { inline: [/solid-js/] } },
  },
})
