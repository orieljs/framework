import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { devRenderer, makeNavApp, navPage, navState } from './support/navApp'
import { buildSsr, removeApp } from './support/ssr'
import { startSsrBundle, type SsrProcess } from './support/ssrServer'

describe.each(['react', 'vue', 'svelte', 'solid'] as const)('%s', (framework) => {
  let app: string
  let server: SsrProcess

  beforeAll(async () => {
    app = makeNavApp(framework)
    server = await startSsrBundle(await buildSsr(app, framework))
  }, 120_000)
  afterAll(async () => {
    await server?.close()
    removeApp(app)
  })

  test('the SSR bundle renders currentRoute() and isCurrentRoute() for the page being rendered', async () => {
    expect(navState((await server.render(navPage('/other'))).body)).toEqual({ active: true, current: 'other' })
    expect(navState((await server.render(navPage('/'))).body)).toEqual({ active: false, current: 'home' })
    expect(navState((await server.render(navPage('/other?tab=1'))).body)).toEqual({ active: true, current: 'other' })
  })

  test('concurrent renders each see their own page', async () => {
    const urls = Array.from({ length: 20 }, (_, index) => (index % 2 === 0 ? '/other' : '/'))
    const bodies = await Promise.all(urls.map(async (url) => (await server.render(navPage(url))).body))
    expect(bodies.map((body) => navState(body).current)).toEqual(urls.map((url) => (url === '/' ? 'home' : 'other')))
  })

  test('dev SSR (vite dev) renders the same', async () => {
    const renderer = await devRenderer(app, framework)
    try {
      expect(navState((await renderer.render(navPage('/other'))).body)).toEqual({ active: true, current: 'other' })
      expect(navState((await renderer.render(navPage('/'))).body)).toEqual({ active: false, current: 'home' })
    } finally {
      await renderer.close()
    }
  }, 60_000)
})
