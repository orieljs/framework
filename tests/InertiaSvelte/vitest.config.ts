import { defineProject } from 'vitest/config'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { browserBuilds, conditions } from '../InertiaClient/conformance/projects.ts'

export default defineProject({
  root: import.meta.dirname,
  // No svelte.config.js here: the defaults, without the 'no Svelte config found' notice.
  plugins: [svelte({ configFile: false })],
  // 'svelte': @inertiajs/svelte exports only under it.
  resolve: { conditions: ['svelte', ...conditions], alias: browserBuilds('svelte') },
  ssr: { resolve: { conditions: ['svelte', ...conditions], externalConditions: ['oriel-source'] } },
  oxc: { jsx: { development: false } },
  test: {
    name: 'inertia-svelte',
    include: ['**/*.test.ts'],
    environment: '../InertiaClient/conformance/environment.ts',
    server: { deps: { inline: [/svelte/] } },
  },
})
