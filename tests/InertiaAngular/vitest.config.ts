import { defineProject } from 'vitest/config'
import angular from '@analogjs/vite-plugin-angular'
import { conditions } from '../InertiaClient/conformance/projects.ts'

export default defineProject({
  root: import.meta.dirname,
  plugins: [angular({ tsconfig: `${import.meta.dirname}/tsconfig.json`, jit: false })],
  resolve: { conditions },
  ssr: { resolve: { conditions, externalConditions: ['oriel-source'] } },
  // Analog turns oxc off in tests (its compiler emits the TypeScript it owns); Oriel TSX (the conformance root view) still needs it.
  oxc: { jsx: { development: false } },
  test: {
    name: 'inertia-angular',
    include: ['**/*.test.ts'],
    environment: '../InertiaClient/conformance/environment.ts',
    pool: 'forks',
  },
})
