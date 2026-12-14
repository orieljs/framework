import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { configDefaults, defineConfig } from 'vitest/config'
import { defaultServerConditions } from 'vite'
import { decorators } from './src/Oriel/Vite/decorators.ts'

// 'module' is dropped: some packages (@aws-sdk/*) ship bundler-only ESM under it that Node can't load.
const conditions = ['oriel-source', ...defaultServerConditions.filter((c) => c !== 'module')]

// The database and Redis addresses some tests need (.env.testing.example); a variable already set wins.
const servers = join(import.meta.dirname, '.env.testing')
if (existsSync(servers)) process.loadEnvFile(servers)

/** Browser-code projects: each has its own vitest.config.ts (framework plugin, client transforms). */
const BROWSER_PROJECTS = ['InertiaReact', 'InertiaVue', 'InertiaSvelte', 'InertiaSolid', 'InertiaAngular']

export default defineConfig({
  plugins: [decorators()],
  resolve: { conditions },
  ssr: { resolve: { conditions, externalConditions: ['oriel-source'] } },
  // The `automatic` JSX transform resolves to `<jsxImportSource>/jsx-dev-runtime` in dev mode (which Vitest
  // uses by default) and `<jsxImportSource>/jsx-runtime` otherwise. @orieljs/view only exports jsx-runtime.
  oxc: { jsx: { development: false } },
  test: {
    // Angular logs this on every app bootstrap in development mode (the inertia-angular project).
    onConsoleLog: (log) => (log.includes('Angular is running in development mode') ? false : undefined),
    projects: [
      {
        extends: true,
        test: {
          name: 'oriel',
          include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
          exclude: [...configDefaults.exclude, ...BROWSER_PROJECTS.map((name) => `tests/${name}/**`)],
          environment: 'node',
          typecheck: { enabled: true, include: ['tests/**/*.test-d.ts'], exclude: BROWSER_PROJECTS.map((name) => `tests/${name}/**`) },
        },
      },
      ...BROWSER_PROJECTS.map((name) => `tests/${name}/vitest.config.ts`),
    ],
  },
})
