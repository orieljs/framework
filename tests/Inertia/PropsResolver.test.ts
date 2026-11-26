import { LengthAwarePaginator } from '@orieljs/database'
import { IncomingRequest, JsonResource } from '@orieljs/http'
import { AlwaysProp, DeferProp, MergeProp, OnceProp, OptionalProp, PropsResolver } from '@orieljs/inertia'
import { describe, expect, test } from 'vitest'

const request = (headers: Record<string, string> = {}) => new IncomingRequest(new Request('http://localhost/page', { headers }))
const partial = (only: string, extra: Record<string, string> = {}) =>
  request({ 'X-Inertia': 'true', 'X-Inertia-Partial-Component': 'Page', 'X-Inertia-Partial-Data': only, ...extra })
const resolve = (http: IncomingRequest, props: Record<string, unknown>, shared: Record<string, unknown> = {}) =>
  new PropsResolver(http, 'Page').resolve(shared, props)

describe('first loads', () => {
  test('resolve callbacks, promises and toJSON(), and skip optional and deferred props', async () => {
    const { props, metadata } = await resolve(request(), {
      a: 1,
      b: () => 2,
      c: async () => 3,
      d: Promise.resolve(4),
      at: new Date('2026-09-30T00:00:00.000Z'),
      model: { toJSON: () => ({ id: 7 }) },
      optional: new OptionalProp(() => 'o'),
      deferred: new DeferProp(() => 'd', 'side'),
    })
    expect(props).toEqual({ a: 1, b: 2, c: 3, d: 4, at: '2026-09-30T00:00:00.000Z', model: { id: 7 } })
    expect(metadata).toEqual({ deferredProps: { side: ['deferred'] } })
  })

  test('walk into plain objects and arrays, and unpack dotted keys', async () => {
    const { props, metadata } = await resolve(request(), {
      list: [1, () => 2, new DeferProp(() => 3)],
      'user.name': 'Ann',
      user: { id: 1 },
    })
    expect(props).toEqual({ list: [1, 2], user: { id: 1, name: 'Ann' } })
    expect(metadata.deferredProps).toEqual({ default: ['list.2'] })
  })

  test('never mutate the objects the caller passed in', async () => {
    const inner = { id: 1 }
    const user = { inner }
    const defaults = { theme: 'dark' }
    const { props } = await resolve(request(), { user, 'user.name': 'Ann', 'user.inner.extra': true }, { auth: defaults, 'auth.user': 'Bo' })
    expect(props).toEqual({ user: { inner: { id: 1, extra: true }, name: 'Ann' }, auth: { theme: 'dark', user: 'Bo' } })
    expect(user).toEqual({ inner: { id: 1 } })
    expect(inner).toEqual({ id: 1 })
    expect(defaults).toEqual({ theme: 'dark' })
  })

  test('never mutate arrays or their elements reached through a dotted key', async () => {
    const element = { id: 1, deep: { a: 1 } }
    const list = [element]
    const { props } = await resolve(request(), { list, 'list.0.name': 'x', 'list.0.deep.b': 2 })
    expect(props).toEqual({ list: [{ id: 1, name: 'x', deep: { a: 1, b: 2 } }] })
    expect(list).toEqual([{ id: 1, deep: { a: 1 } }])
    expect(list[0]).toBe(element)
    expect(element).toEqual({ id: 1, deep: { a: 1 } })
  })

  test('never mutate a class instance reached through a dotted key', async () => {
    class Settings {
      theme = 'dark'
    }
    const settings = new Settings()
    const { props } = await resolve(request(), { settings, 'settings.lang': 'en' })
    expect(props.settings).toMatchObject({ theme: 'dark', lang: 'en' })
    expect(settings).toEqual({ theme: 'dark' })
  })

  test('list the shared prop keys (top level only)', async () => {
    const { metadata } = await resolve(request(), { page: 1 }, { errors: {}, 'auth.user': null })
    expect(metadata.sharedProps).toEqual(['errors', 'auth'])
  })
})

describe('partial reloads', () => {
  test('only and except by dot path, AlwaysProps always included', async () => {
    const props = {
      a: 1,
      b: new OptionalProp(() => 2),
      c: new AlwaysProp(3),
      nested: { x: 1, y: new DeferProp(() => 2) },
    }
    expect((await resolve(partial('b,nested.y'), props)).props).toEqual({ b: 2, c: 3, nested: { y: 2 } })
    expect((await resolve(partial('a,b', { 'X-Inertia-Partial-Except': 'b' }), props)).props).toEqual({ a: 1, c: 3 })
  })

  test('the children of a resolved value are not filtered', async () => {
    const { props } = await resolve(partial('auth.user'), { auth: () => ({ user: 'Ann', token: 'x' }) })
    expect(props).toEqual({ auth: { user: 'Ann', token: 'x' } })
  })

  test('a callback may return a prop type, which is then treated as that prop', async () => {
    const { props, metadata } = await resolve(request(), { later: () => new DeferProp(() => 'x') })
    expect(props).toEqual({})
    expect(metadata.deferredProps).toEqual({ default: ['later'] })
  })
})

describe('metadata', () => {
  test('merge props, and reset suppressing their label', async () => {
    const props = { items: new MergeProp([1]), top: new MergeProp([1]).prepend(), deep: new MergeProp({}).deepMerge(), keyed: new MergeProp([]).matchOn('id') }
    expect((await resolve(request(), props)).metadata).toEqual({
      mergeProps: ['items', 'keyed'],
      prependProps: ['top'],
      deepMergeProps: ['deep'],
      matchPropsOn: ['keyed.id'],
    })
    const reset = await resolve(partial('items', { 'X-Inertia-Reset': 'items' }), props)
    expect(reset.metadata.mergeProps).toBeUndefined()
  })

  test('once props: listed with their expiry, skipped when the client has them (not on partial reloads)', async () => {
    const props = { plans: new OnceProp(() => ['a']) }
    expect((await resolve(request(), props)).metadata.onceProps).toEqual({ plans: { prop: 'plans', expiresAt: null } })
    const loaded = await resolve(request({ 'X-Inertia': 'true', 'X-Inertia-Except-Once-Props': 'plans' }), props)
    expect(loaded.props).toEqual({})
    expect(loaded.metadata.onceProps).toEqual({ plans: { prop: 'plans', expiresAt: null } })
    const reload = await resolve(partial('plans', { 'X-Inertia-Except-Once-Props': 'plans' }), props)
    expect(reload.props).toEqual({ plans: ['a'] })
  })

  test('a rescued deferred prop is reported and left out', async () => {
    const reported: unknown[] = []
    const props = { broken: new DeferProp(() => Promise.reject(new Error('down')), 'default', { rescue: true }) }
    const result = await new PropsResolver(partial('broken'), 'Page', { report: (error) => void reported.push(error) }).resolve({}, props)
    expect(result.props).toEqual({})
    expect(result.metadata.rescuedProps).toEqual(['broken'])
    expect(reported).toHaveLength(1)
  })

  test('an unrescued error fails the page', async () => {
    await expect(resolve(partial('broken'), { broken: new DeferProp(() => Promise.reject(new Error('down'))) })).rejects.toThrow('down')
  })
})

describe('raw promise props', () => {
  const rejectLater = (message: string) => new Promise((_, reject) => setTimeout(() => reject(new Error(message)), 5))

  async function unhandledDuring(run: () => Promise<unknown>): Promise<unknown[]> {
    const unhandled: unknown[] = []
    const listener = (reason: unknown) => void unhandled.push(reason)
    process.on('unhandledRejection', listener)
    try {
      await run().catch(() => undefined)
      await new Promise((settle) => setTimeout(settle, 30))
    } finally {
      process.off('unhandledRejection', listener)
    }
    return unhandled
  }

  test('a rejecting promise left out of a partial reload is not an unhandled rejection', async () => {
    const unhandled = await unhandledDuring(async () => {
      const { props } = await resolve(partial('a'), { a: 1, posts: rejectLater('filtered'), nested: { list: [rejectLater('nested')] } })
      expect(props).toEqual({ a: 1 })
    })
    expect(unhandled).toEqual([])
  })

  test('a rejecting promise after a prop that throws is not an unhandled rejection', async () => {
    const unhandled = await unhandledDuring(async () => {
      await expect(resolve(request(), { boom: () => { throw new Error('boom') }, later: rejectLater('later') })).rejects.toThrow('boom')
    })
    expect(unhandled).toEqual([])
  })

  test('a rejecting promise that is sent still fails the page with its own error', async () => {
    await expect(resolve(request(), { a: 1, posts: rejectLater('query failed') })).rejects.toThrow('query failed')
  })
})

class ItemResource extends JsonResource<{ id: number; title: string }> {
  override toArray() {
    return { id: this.resource.id, title: this.resource.title }
  }
}

describe('API resources as props', () => {
  const items = [
    { id: 1, title: 'One' },
    { id: 2, title: 'Two' },
  ]

  test('a resource prop arrives as its response body', async () => {
    const page = new LengthAwarePaginator(items, 3, 2, 1, { path: 'http://localhost/posts' })
    const { props } = await resolve(request(), { posts: ItemResource.collection(page), post: ItemResource.make(items[0]!) })
    const posts = props.posts as { data: unknown[]; links: Record<string, unknown>; meta: Record<string, unknown> }
    expect([posts.data, Object.keys(posts.links), posts.meta.total]).toEqual([items, ['first', 'last', 'prev', 'next'], 3])
    expect(props.post).toEqual({ data: items[0] })
  })

  test('a resource inside a plain prop object too', async () => {
    const { props } = await resolve(request(), { page: { posts: ItemResource.collection(items) } })
    expect(props.page).toEqual({ posts: { data: items } })
  })
})
