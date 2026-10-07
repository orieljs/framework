import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { ADAPTERS, buildSsr, makeApp, removeApp } from './support/ssr'

let app: string | undefined
afterEach(() => {
  if (app !== undefined) removeApp(app)
  app = undefined
})

describe.each(['react', 'vue', 'svelte', 'solid'] as const)('%s', (framework) => {
  test('vite build --ssr fails when the entry exports createInertiaApp() instead of calling it', async () => {
    app = makeApp(framework)
    writeFileSync(join(app, 'resources', 'js', 'ssr.ts'), `import { createInertiaApp } from '${ADAPTERS[framework].pkg}'\n\nexport default createInertiaApp({ pages: './pages' })\n`)
    await expect(buildSsr(app, framework)).rejects.toThrow("doesn't start the SSR server")
    expect(existsSync(join(app, 'bootstrap', 'ssr', 'ssr.js'))).toBe(false)
  }, 120_000)
})
