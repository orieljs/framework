import { defineConfig } from 'vitest/config'
import { defaultServerConditions } from 'vite'

// 'module' is dropped: some packages (@aws-sdk/*) ship bundler-only ESM under it that Node can't load.
const conditions = ['oriel-source', ...defaultServerConditions.filter((c) => c !== 'module')]

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions, externalConditions: ['oriel-source'] } },
  // The `automatic` JSX transform resolves to `<jsxImportSource>/jsx-dev-runtime` in dev mode (which Vitest
  // uses by default) and `<jsxImportSource>/jsx-runtime` otherwise. @orieljs/view only exports jsx-runtime.
  oxc: { jsx: { development: false } },
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    environment: 'node',
    typecheck: { enabled: true, include: ['tests/**/*.test-d.ts'] },
  },
})
