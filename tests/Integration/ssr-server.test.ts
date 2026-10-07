import { ConfigRepository, ConsoleKernel } from '@orieljs/framework/contracts'
import { afterEach, expect, test } from 'vitest'
import { InertiaTest } from '../Inertia/support/InertiaTest'
import { buildSsr, makeApp, OTHER_PAGE, removeApp } from './support/ssr'
import { freePort, renderWith, waitForHealth } from './support/ssrServer'

const t = InertiaTest.boot()
let app: string | undefined
afterEach(() => {
  if (app !== undefined) removeApp(app)
  app = undefined
})

test('inertia:start-ssr serves the bundle on the port of inertia.ssr.url; check-ssr and stop-ssr reach it there', async () => {
  app = makeApp('react')
  const bundle = await buildSsr(app, 'react')
  const url = `http://127.0.0.1:${await freePort()}`
  const config = t.app.make(ConfigRepository)
  config.set('inertia.ssr.bundle', bundle)
  config.set('inertia.ssr.url', url)

  const running = t.app.make(ConsoleKernel).call('inertia:start-ssr')
  await waitForHealth(url)
  await t.artisan('inertia:check-ssr').expectsOutputToContain('Inertia SSR server is running.').assertExitCode(0)
  expect((await renderWith(url, OTHER_PAGE)).body).toMatch(/<span data-testid="title"[^>]*>Other page<\/span>/)

  await t.artisan('inertia:stop-ssr').assertExitCode(0)
  expect(await running).toBe(0)
  await t.artisan('inertia:check-ssr').assertExitCode(1)
}, 120_000)
