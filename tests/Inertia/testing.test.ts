import { ConfigRepository } from '@orieljs/contracts'
import { describe, expect, test } from 'vitest'
import { InertiaTest, inertiaHeaders } from './support/InertiaTest'

const t = InertiaTest.boot()

describe('assertInertia()', () => {
  test('reads the page from a first visit or an Inertia visit', async () => {
    ;(await t.get('/posts')).assertInertia((page) =>
      page.component('Posts/Index').url('/posts').version('').has('posts', 1, (post) => post.where('id', 1).where('title', 'Hello')).has('errors').etc(),
    )
    ;(await t.withHeaders(inertiaHeaders()).get('/posts')).assertInertia((page) => page.component('Posts/Index').missing('stats'))
  })

  test('fails for responses that are not Inertia pages', async () => {
    const response = await t.get('/external')
    expect(() => response.assertInertia()).toThrow('Not a valid Inertia response.')
  })

  test('component() checks the page file exists, unless told not to', async () => {
    const response = await t.withHeaders(inertiaHeaders()).get('/props')
    expect(() => response.assertInertia((page) => page.component('Props'))).toThrow('Inertia page component file [Props] does not exist.')
    response.assertInertia((page) => page.component('Props', false))
    t.app.make(ConfigRepository).set('inertia.testing.ensure_pages_exist', false)
    response.assertInertia((page) => page.component('Props'))
  })

  test('component(), url() and version() report mismatches', async () => {
    const response = await t.get('/posts')
    expect(() => response.assertInertia((page) => page.component('Other', false))).toThrow('Unexpected Inertia page component.')
    expect(() => response.assertInertia((page) => page.url('/other'))).toThrow('Unexpected Inertia page url.')
    expect(() => response.assertInertia((page) => page.version('v9'))).toThrow('Unexpected Inertia asset version.')
  })

  test('inertiaPage() and inertiaProps() expose the page', async () => {
    const response = await t.get('/posts')
    expect(response.inertiaPage().component).toBe('Posts/Index')
    expect(response.inertiaProps('posts.0.title')).toBe('Hello')
    expect(response.inertiaProps<Record<string, unknown>>()).toHaveProperty('appName', 'Oriel')
  })
})

describe('reloads and deferred props', () => {
  test('loadDeferredProps() fetches every deferred group through the test client', async () => {
    await (await t.get('/posts')).assertInertia(async (page) => {
      page.missing('stats')
      await page.loadDeferredProps((reloaded) => reloaded.where('stats', { views: 10 }).etc())
    })
  })

  test('loadDeferredProps(group) loads one group', async () => {
    await (await t.get('/props')).assertInertia(async (page) => {
      await page.loadDeferredProps('sidebar', (reloaded) => reloaded.where('grouped', 'grouped').missing('deferred').etc())
    })
  })

  test('reloadOnly() and reloadExcept() check the partial response', async () => {
    await (await t.get('/props')).assertInertia(async (page) => {
      await page.reloadOnly('optional', (reloaded) => reloaded.where('optional', 'optional').missing('plain').etc())
      await page.reloadExcept(['plain', 'nested'], (reloaded) => reloaded.has('optional').etc())
    })
  })

  test('a failing assertion inside an async callback rejects', async () => {
    const response = await t.get('/posts')
    await expect(response.assertInertia(async (page) => page.loadDeferredProps((reloaded) => reloaded.where('stats', { views: 1 })))).rejects.toThrow(
      'Property [stats] does not match the expected value.',
    )
  })
})

describe('flash assertions', () => {
  test('hasFlash() and missingFlash() read page.flash', async () => {
    ;(await t.withHeaders(inertiaHeaders()).get('/flash-render')).assertInertia((page) => page.hasFlash('toast').hasFlash('toast', 'Now').missingFlash('other'))
  })

  test('assertInertiaFlash() reads the flash waiting in the session', async () => {
    ;(await t.get('/flash')).assertInertiaFlash('message', 'Saved').assertInertiaFlashMissing('other')
  })
})

describe('assertJson(callback)', () => {
  test('gives fluent JSON assertions over any JSON response', async () => {
    ;(await t.withHeaders(inertiaHeaders()).get('/posts')).assertJson((json) => json.where('component', 'Posts/Index').has('props').etc())
  })
})
