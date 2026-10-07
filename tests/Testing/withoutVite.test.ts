import { vite, viteReactRefresh } from '@orieljs/foundation'
import { describe, expect, test } from 'vitest'
import { KernelTest } from './support/app'

const t = KernelTest.boot()

const page = () => new Response(`<head>${viteReactRefresh()?.toHtml() ?? ''}${vite(['resources/css/app.css', 'resources/js/app.tsx']).toHtml()}</head>`)

describe('withoutVite()', () => {
  test('without it, vite() needs a built manifest (a feature test of a page would fail)', async () => {
    t.kernel.on('GET', '/page', page)
    ;(await t.get('/page')).assertStatus(500)
  })

  test("with it, vite() renders nothing in this test's requests (Laravel's withoutVite())", async () => {
    t.kernel.on('GET', '/page', page)
    expect(t.withoutVite()).toBe(t)
    ;(await t.get('/page')).assertOk().assertContent('<head></head>')
  })

  test('the next test has real Vite again (a fresh application)', async () => {
    t.kernel.on('GET', '/page', page)
    ;(await t.get('/page')).assertStatus(500)
  })
})
