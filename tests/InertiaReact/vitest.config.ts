import { defineProject } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { conditions } from '../InertiaClient/conformance/projects.ts'

export default defineProject({
  root: import.meta.dirname,
  plugins: [react()],
  resolve: { conditions },
  ssr: { resolve: { conditions, externalConditions: ['oriel-source'] } },
  oxc: { jsx: { development: false } },
  test: { name: 'inertia-react', include: ['**/*.test.{ts,tsx}'], environment: '../InertiaClient/conformance/environment.ts', server: { deps: { inline: [/@inertiajs\/react/] } } },
})
