import { defineConfig } from 'vitest/config'
import { defaultServerConditions } from 'vite'

const conditions = ['oriel-source', ...defaultServerConditions]

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions, externalConditions: ['oriel-source'] } },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    typecheck: { enabled: true, include: ['tests/**/*.test-d.ts'] },
  },
})
