import { testingConfig } from '@orieljs/framework/testing'
import { decorators } from '@orieljs/vite'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Lowers TC39 decorators (Live's @On, @Locked, @Computed): Node can't run them yet.
  plugins: [decorators()],
  // Vitest runs the dev JSX runtime by default; the framework only exports jsx-runtime.
  oxc: { jsx: { runtime: 'automatic', importSource: '@orieljs/framework', development: false } },
  test: {
    // SQLite in memory, or TEST_DATABASE_URL's database; never DB_URL, as RefreshDatabase wipes the database it runs on.
    // Set here to win over .env, which Bun loads before the tests start.
    ...testingConfig(),
    include: ['tests/**/*.test.{ts,tsx}'],
    environment: 'node',
    // The framework imports the app's config, routes and models at runtime; running it through Vitest lets those
    // TypeScript files resolve the same way the app's own imports do.
    server: { deps: { inline: ['@orieljs/framework'] } },
  },
})
