import { createHash } from 'node:crypto'
import { ConfigRepository, type InertiaPage } from '@orieljs/contracts'
import { describe, expect, test } from 'vitest'
import { InertiaTest, inertiaHeaders } from './support/InertiaTest'

const t = InertiaTest.boot()

/** The page object of an Inertia (JSON) response. */
const pageOf = (content: string): InertiaPage => JSON.parse(content) as InertiaPage

/** The page object embedded in a first-visit HTML response. */
function embeddedPage(html: string): InertiaPage {
  const match = /<script data-page="app" type="application\/json">(.*?)<\/script>/s.exec(html)
  expect(match).not.toBeNull()
  return JSON.parse(match![1]!) as InertiaPage
}

describe('first visit (HTML)', () => {
  test('renders the root view with the page script and the mount element', async () => {
    const response = await t.get('/')
    response.assertOk().assertHeader('Vary', 'X-Inertia')
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(response.content).toContain('<div id="app"></div>')
    const page = embeddedPage(response.content)
    expect(page).toMatchObject({ component: 'Home', url: '/', version: '' })
    expect(page.props).toMatchObject({ greeting: 'Hello </script>', appName: 'Oriel', errors: {} })
  })

  test('escapes slashes and angle brackets so the JSON cannot close the script element', async () => {
    const response = await t.get('/')
    expect(response.content).not.toContain('</script>"')
    expect(response.content).toContain('Hello \\u003c\\/script\\u003e')
  })

  test('lists the shared prop keys', async () => {
    const page = embeddedPage((await t.get('/')).content)
    expect(page.sharedProps).toEqual(['errors', 'appName', 'auth'])
  })
})

describe('Inertia visits (JSON)', () => {
  test('return the page object with X-Inertia and Vary headers', async () => {
    const response = await t.withHeaders(inertiaHeaders()).get('/posts?page=2')
    response.assertOk().assertHeader('X-Inertia', 'true').assertHeader('Vary', 'X-Inertia')
    const page = pageOf(response.content)
    expect(page.component).toBe('Posts/Index')
    expect(page.url).toBe('/posts?page=2')
    expect(page.props.posts).toEqual([{ id: 1, title: 'Hello' }])
  })

  test('leave optional and deferred props out of the first load, listing the deferred groups', async () => {
    const page = pageOf((await t.withHeaders(inertiaHeaders()).get('/props')).content)
    expect(page.props).toMatchObject({ plain: 'value', lazy: 'resolved', always: 'always', nested: { a: 1, b: { c: 2 } } })
    expect(page.props).not.toHaveProperty('optional')
    expect(page.props).not.toHaveProperty('deferred')
    expect(page.props.nested).toEqual({ a: 1, b: { c: 2 } })
    expect(page.deferredProps).toEqual({ default: ['deferred', 'nested.b.d'], sidebar: ['grouped'] })
  })

  test('unpack dotted prop keys into nested objects', async () => {
    const page = pageOf((await t.withHeaders(inertiaHeaders()).get('/props')).content)
    expect(page.props.dotted).toEqual({ key: 'dot' })
  })
})

describe('concurrent requests', () => {
  test('two overlapping requests each see only their own shared props and CSP nonce', async () => {
    // Each request shares its values, then waits until the other has shared too before rendering.
    const [a, b] = await Promise.all([
      t.withHeaders(inertiaHeaders()).get('/isolation?who=a&other=b'),
      t.withHeaders(inertiaHeaders()).get('/isolation?who=b&other=a'),
    ])
    expect(pageOf(a.content).props).toMatchObject({ who: 'a', auth: { user: { name: 'a' } }, nonce: 'nonce-a' })
    expect(pageOf(b.content).props).toMatchObject({ who: 'b', auth: { user: { name: 'b' } }, nonce: 'nonce-b' })
  })
})

describe('partial reloads', () => {
  const partial = (only: string, extra: Record<string, string> = {}) =>
    inertiaHeaders('', { 'X-Inertia-Partial-Component': 'Props', 'X-Inertia-Partial-Data': only, ...extra })

  test('send only the requested props, plus AlwaysProps', async () => {
    const page = pageOf((await t.withHeaders(partial('deferred,optional')).get('/props')).content)
    expect(page.props).toEqual({ deferred: 'deferred', optional: 'optional', always: 'always', errors: {} })
    expect(page.deferredProps).toBeUndefined()
  })

  test('reach into nested props by dot path', async () => {
    const page = pageOf((await t.withHeaders(partial('nested.b.d')).get('/props')).content)
    expect(page.props.nested).toEqual({ b: { d: 'nested deferred' } })
  })

  test('except removes props (and wins over only)', async () => {
    const page = pageOf((await t.withHeaders(partial('plain,lazy', { 'X-Inertia-Partial-Except': 'lazy' })).get('/props')).content)
    expect(page.props).toEqual({ plain: 'value', always: 'always', errors: {} })
  })

  test('except-only partials resolve every optional and deferred prop not excluded', async () => {
    const headers = inertiaHeaders('', { 'X-Inertia-Partial-Component': 'Props', 'X-Inertia-Partial-Except': 'nested,dotted' })
    const page = pageOf((await t.withHeaders(headers).get('/props')).content)
    expect(page.props).toMatchObject({ optional: 'optional', deferred: 'deferred', grouped: 'grouped' })
  })

  test('a different component is a full visit', async () => {
    const headers = inertiaHeaders('', { 'X-Inertia-Partial-Component': 'Other', 'X-Inertia-Partial-Data': 'plain' })
    const page = pageOf((await t.withHeaders(headers).get('/props')).content)
    expect(page.props).toHaveProperty('lazy')
    expect(page.props).not.toHaveProperty('deferred')
  })
})

describe('merge props', () => {
  test('label append, prepend, deep and path merges with match keys', async () => {
    const page = pageOf((await t.withHeaders(inertiaHeaders()).get('/merge')).content)
    expect(page.mergeProps).toEqual(['items', 'users', 'feed.data', 'later'])
    expect(page.prependProps).toEqual(['first'])
    expect(page.deepMergeProps).toEqual(['settings'])
    expect(page.matchPropsOn).toEqual(['users.id', 'feed.data.id'])
    expect(page.deferredProps).toEqual({ default: ['later'] })
  })

  test('X-Inertia-Reset drops the merge label so the client replaces the value', async () => {
    const headers = inertiaHeaders('', { 'X-Inertia-Partial-Component': 'Merge', 'X-Inertia-Partial-Data': 'items,later', 'X-Inertia-Reset': 'items' })
    const page = pageOf((await t.withHeaders(headers).get('/merge')).content)
    expect(page.props).toMatchObject({ items: [1, 2], later: [3] })
    expect(page.mergeProps).toEqual(['later'])
  })
})

describe('once props', () => {
  test('list their keys and expiry', async () => {
    const before = Date.now()
    const page = pageOf((await t.withHeaders(inertiaHeaders()).get('/once')).content)
    expect(page.props).toMatchObject({ plans: ['basic', 'pro'], countries: ['NL'], fresh: 'fresh' })
    expect(page.onceProps?.plans).toEqual({ prop: 'plans', expiresAt: null })
    expect(page.onceProps?.['country-list']?.prop).toBe('countries')
    expect(page.onceProps?.['country-list']?.expiresAt).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000 + 59_000)
  })

  test('are skipped when the client already has them, unless fresh()', async () => {
    const headers = inertiaHeaders('', { 'X-Inertia-Except-Once-Props': 'plans,country-list,fresh' })
    const page = pageOf((await t.withHeaders(headers).get('/once')).content)
    expect(page.props).not.toHaveProperty('plans')
    expect(page.props).not.toHaveProperty('countries')
    expect(page.props.fresh).toBe('fresh')
    expect(Object.keys(page.onceProps ?? {})).toEqual(['plans', 'country-list', 'fresh'])
  })
})

describe('infinite scroll', () => {
  test('sends scroll metadata and appends the wrapper by default', async () => {
    const page = pageOf((await t.withHeaders(inertiaHeaders()).get('/scroll?page=2')).content)
    expect(page.props.posts).toEqual({ data: [2], current_page: 2 })
    expect(page.scrollProps).toEqual({ posts: { pageName: 'page', previousPage: 1, nextPage: 3, currentPage: 2, reset: false } })
    expect(page.mergeProps).toEqual(['posts.data'])
  })

  test('prepends when the client scrolls up', async () => {
    const headers = inertiaHeaders('', { 'X-Inertia-Infinite-Scroll-Merge-Intent': 'prepend' })
    const page = pageOf((await t.withHeaders(headers).get('/scroll?page=1')).content)
    expect(page.prependProps).toEqual(['posts.data'])
    expect(page.scrollProps?.posts).toMatchObject({ previousPage: null, nextPage: 2 })
  })
})

describe('rescued deferred props', () => {
  test('are left out and listed in rescuedProps instead of failing the page', async () => {
    const headers = inertiaHeaders('', { 'X-Inertia-Partial-Component': 'Rescue', 'X-Inertia-Partial-Data': 'safe' })
    const response = await t.withHeaders(headers).get('/rescue')
    response.assertOk()
    const page = pageOf(response.content)
    expect(page.props).not.toHaveProperty('safe')
    expect(page.rescuedProps).toEqual(['safe'])
  })
})

describe('asset versions', () => {
  test('a GET from a page with another version gets 409 with the full URL and the current version', async () => {
    const response = await t.withHeaders(inertiaHeaders('stale')).get('/posts?page=2')
    response.assertStatus(409).assertHeader('X-Inertia-Location', 'http://localhost/posts?page=2').assertHeader('X-Inertia-Version', '')
  })

  test('the default version is a hash of app.asset_url', async () => {
    t.app.make(ConfigRepository).set('app.asset_url', 'https://cdn.example.com')
    const response = await t.withHeaders(inertiaHeaders()).get('/posts')
    response.assertStatus(409).assertHeader('X-Inertia-Version', createHash('md5').update('https://cdn.example.com').digest('hex'))
  })

  test('non-GET requests are never answered with 409', async () => {
    ;(await t.withHeaders(inertiaHeaders('stale')).put('/posts/1')).assertStatus(303)
  })
})

describe('redirects', () => {
  test.each(['put', 'patch', 'delete'] as const)('302 after %s becomes 303', async (method) => {
    ;(await t.withHeaders(inertiaHeaders())[method]('/posts/1')).assertStatus(303).assertLocation('/posts')
  })

  test('a POST keeps its 302', async () => {
    ;(await t.withHeaders(inertiaHeaders()).post('/posts', { title: 'T', body: 'Long body' })).assertStatus(302)
  })

  test('non-Inertia requests are untouched', async () => {
    ;(await t.put('/posts/1')).assertStatus(302)
  })

  test('a redirect to a #fragment becomes 409 with X-Inertia-Redirect', async () => {
    ;(await t.withHeaders(inertiaHeaders()).get('/fragment')).assertStatus(409).assertHeader('X-Inertia-Redirect', 'http://localhost/#comments')
  })

  test('prefetch requests keep the fragment redirect', async () => {
    ;(await t.withHeaders(inertiaHeaders('', { Purpose: 'prefetch' })).get('/fragment')).assertStatus(302)
  })

  test('Inertia.location() is a 409 with X-Inertia-Location for Inertia visits', async () => {
    ;(await t.withHeaders(inertiaHeaders()).get('/external')).assertStatus(409).assertHeader('X-Inertia-Location', 'https://example.com/pay')
  })

  test('Inertia.location() is a plain redirect for other requests', async () => {
    ;(await t.get('/external')).assertStatus(302).assertLocation('https://example.com/pay')
  })

  test('an empty response to an Inertia visit redirects back', async () => {
    ;(await t.withHeaders(inertiaHeaders('', { Referer: 'http://localhost/posts' })).get('/empty')).assertRedirect('/posts')
  })
})

describe('validation errors', () => {
  test('are shared as field → first message after the redirect back', async () => {
    ;(await t.from('/posts').withHeaders(inertiaHeaders()).post('/posts', { body: 'abc' })).assertRedirect('/posts')
    const page = pageOf((await t.withHeaders(inertiaHeaders()).get('/posts')).content)
    expect(page.props.errors).toEqual({ title: 'The title field is required.', body: 'The body field must be at least 5 characters.' })
  })

  test('go under the X-Inertia-Error-Bag name', async () => {
    await t.from('/posts').withHeaders(inertiaHeaders('', { 'X-Inertia-Error-Bag': 'createPost' })).post('/posts', {})
    const page = pageOf((await t.withHeaders(inertiaHeaders('', { 'X-Inertia-Error-Bag': 'createPost' })).get('/posts')).content)
    expect(Object.keys(page.props.errors as object)).toEqual(['createPost'])
  })
})

describe('flash data and history', () => {
  test('Inertia.flash() reaches the next page once', async () => {
    await t.withHeaders(inertiaHeaders()).get('/flash')
    expect(pageOf((await t.withHeaders(inertiaHeaders()).get('/')).content).flash).toEqual({ message: 'Saved' })
    expect(pageOf((await t.withHeaders(inertiaHeaders()).get('/')).content).flash).toBeUndefined()
  })

  test('flash() on a response lands on that page', async () => {
    expect(pageOf((await t.withHeaders(inertiaHeaders()).get('/flash-render')).content).flash).toEqual({ toast: 'Now' })
  })

  test('clearHistory() marks the next page', async () => {
    await t.withHeaders(inertiaHeaders()).get('/clear-history')
    expect(pageOf((await t.withHeaders(inertiaHeaders()).get('/')).content).clearHistory).toBe(true)
  })

  test('the inertia.encrypt middleware encrypts the history state', async () => {
    const page = pageOf((await t.withHeaders(inertiaHeaders()).get('/encrypted')).content)
    expect(page.encryptHistory).toBe(true)
    expect(pageOf((await t.withHeaders(inertiaHeaders()).get('/')).content)).not.toHaveProperty('encryptHistory')
  })

  test('preserveFragment() marks the next page', async () => {
    await t.withHeaders(inertiaHeaders()).get('/preserve')
    expect(pageOf((await t.withHeaders(inertiaHeaders()).get('/')).content).preserveFragment).toBe(true)
  })
})
