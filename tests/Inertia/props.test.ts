import { AlwaysProp, DeferProp, MergeProp, OnceProp, OptionalProp, ScrollProp, scrollMetadataFrom } from '@orieljs/inertia'
import { describe, expect, test } from 'vitest'

describe('prop types', () => {
  test('resolve values and (async) callbacks', async () => {
    expect(await new AlwaysProp('x').resolve()).toBe('x')
    expect(await new AlwaysProp(async () => 'y').resolve()).toBe('y')
    expect(await new OptionalProp(() => 1).resolve()).toBe(1)
  })

  test('behaviour flags match inertia-laravel', () => {
    expect(new AlwaysProp(1).isAlways()).toBe(true)
    expect(new OptionalProp(() => 1).ignoresFirstLoad()).toBe(true)
    const deferred = new DeferProp(() => 1, 'sidebar')
    expect([deferred.ignoresFirstLoad(), deferred.shouldDefer(), deferred.group(), deferred.shouldMerge()]).toEqual([true, true, 'sidebar', false])
    expect(new DeferProp(() => 1).group()).toBe('default')
    expect(new MergeProp([1]).shouldMerge()).toBe(true)
    expect(new OnceProp(() => 1).shouldResolveOnce()).toBe(true)
    expect(new AlwaysProp(1).once().shouldResolveOnce()).toBe(false)
  })

  test('merge placement: root append/prepend, paths and match keys', () => {
    const root = new MergeProp([1])
    expect([root.appendsAtRoot(), root.prependsAtRoot()]).toEqual([true, false])
    expect(new MergeProp([1]).prepend().prependsAtRoot()).toBe(true)
    const paths = new MergeProp({}).append('data', 'id').prepend({ top: 'uuid' })
    expect([paths.appendsAtRoot(), paths.appendsAtPaths(), paths.prependsAtPaths(), paths.matchesOn()]).toEqual([false, ['data'], ['top'], ['data.id', 'top.uuid']])
    expect(new MergeProp({}).deepMerge().shouldDeepMerge()).toBe(true)
  })

  test('once options: key, freshness and expiry in epoch milliseconds', () => {
    const prop = new OnceProp(() => 1).as('plans').fresh().until(90)
    expect([prop.getKey(), prop.shouldBeRefreshed()]).toEqual(['plans', true])
    expect(prop.expiresAt()! - Date.now()).toBeGreaterThan(88_000)
    expect(new OnceProp(() => 1).expiresAt()).toBeNull()
    expect(new DeferProp(() => 1).once(true, { as: 'x', until: new Date(Date.now() + 10_000) }).getKey()).toBe('x')
  })

  test('scroll props resolve once and read paginator metadata', async () => {
    let calls = 0
    const paginator = { getPageName: () => 'p', currentPage: () => 1, hasMorePages: () => false }
    const prop = new ScrollProp(() => (calls++, paginator))
    expect(await prop.metadata()).toEqual({ pageName: 'p', previousPage: null, nextPage: null, currentPage: 1 })
    await prop.resolve()
    expect(calls).toBe(1)
    expect(prop.configureMergeIntent('prepend').prependsAtPaths()).toEqual(['data'])
  })

  test('cursor paginators use encoded cursors', () => {
    const cursor = (value: string) => ({ encode: () => value })
    const metadata = scrollMetadataFrom({ getCursorName: () => 'cursor', cursor: () => cursor('c2'), previousCursor: () => cursor('c1'), nextCursor: () => undefined })
    expect(metadata).toEqual({ pageName: 'cursor', previousPage: 'c1', nextPage: null, currentPage: 'c2' })
    expect(() => scrollMetadataFrom([1, 2])).toThrow(/not a paginator/)
  })
})
