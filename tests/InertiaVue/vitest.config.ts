import { defineProject } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { conditions } from '../InertiaClient/conformance/projects.ts'

export default defineProject({
  root: import.meta.dirname,
  plugins: [vue()],
  resolve: { conditions },
  ssr: { resolve: { conditions, externalConditions: ['oriel-source'] } },
  oxc: { jsx: { development: false } },
  test: { name: 'inertia-vue', include: ['**/*.test.ts'], environment: '../InertiaClient/conformance/environment.ts', server: { deps: { inline: [/@inertiajs\/vue3/] } } },
})
