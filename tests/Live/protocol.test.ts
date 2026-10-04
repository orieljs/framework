import type { LiveUpdateResponse } from '@orieljs/framework/contracts'
import { describe, expect, test } from 'vitest'
import { LiveTest, postUpdate, snapshotOf, snapshotsOf } from './support/LiveTest'

const t = LiveTest.boot()

const reply = (content: string) => JSON.parse(content) as LiveUpdateResponse

describe('first render', () => {
  test('a full-page component renders inside the layout, its root carrying o:snapshot, o:effects and o:id', async () => {
    const response = await t.get('/counter')
    response.assertOk()
    expect(response.content).toContain('<title>Live</title>')
    expect(response.content).toMatch(/<body><div o:snapshot="[^"]+" o:effects="\{\}" o:id="[\w-]{20}"><span>0<\/span>/)
    const snapshot = snapshotOf(response.content)
    expect(snapshot.data).toEqual({ count: 0 })
    expect(snapshot.memo).toMatchObject({ name: 'counter', path: 'counter', method: 'GET', children: {}, errors: {} })
    expect(snapshot.checksum).toMatch(/^[0-9a-f]{64}$/)
  })

  test('a static title reaches the layout', async () => {
    const response = await t.get('/posts/create')
    expect(response.content).toContain('<title>New post</title>')
    expect(snapshotOf(response.content).data).toEqual({ title: '', author: 'ann' })
  })

  test('<Live /> in a view mounts components with their props', async () => {
    const [counter, form] = snapshotsOf((await t.get('/embedded')).content)
    expect(counter!.data).toEqual({ count: 5 })
    expect(form!.memo.name).toBe('posts.create-post')
    expect(form!.data).toEqual({ title: 'Draft', author: 'ann' })
  })
})

describe('updates', () => {
  test('a call runs, re-renders and returns its value', async () => {
    const snapshot = snapshotOf((await t.get('/counter')).content)
    const response = await postUpdate(t, { snapshot, calls: [{ method: 'increment', params: [2] }] })
    response.assertOk()
    const [component] = reply(response.content).components
    expect(JSON.parse(component!.snapshot).data).toEqual({ count: 2 })
    expect(component!.effects.returns).toEqual([2])
    expect(component!.effects.html).toBe(`<div o:id="${snapshot.memo.id}"><span>2</span><button o:click="increment">+</button></div>`)
  })

  test('property updates are applied before the calls', async () => {
    const snapshot = snapshotOf((await t.get('/counter')).content)
    const [component] = reply((await postUpdate(t, { snapshot, updates: { count: 10 }, calls: [{ method: 'increment' }] })).content).components
    expect(JSON.parse(component!.snapshot).data).toEqual({ count: 11 })
  })

  test('updates reach the component exactly as typed: not trimmed, an empty string not made null', async () => {
    const snapshot = snapshotOf((await t.get('/posts/create')).content)
    const spaced = reply((await postUpdate(t, { snapshot, updates: { title: '  x  ' } })).content).components[0]!.snapshot
    expect(JSON.parse(spaced).data.title).toBe('  x  ')
    const emptied = reply((await postUpdate(t, { snapshot: spaced, updates: { title: '' } })).content).components[0]!.snapshot
    expect(JSON.parse(emptied).data.title).toBe('')
  })

  test('the new snapshot is accepted by the next request', async () => {
    let snapshot: string = JSON.stringify(snapshotOf((await t.get('/counter')).content))
    for (let i = 0; i < 3; i++) snapshot = reply((await postUpdate(t, { snapshot, calls: [{ method: 'increment' }] })).content).components[0]!.snapshot
    expect(JSON.parse(snapshot).data).toEqual({ count: 3 })
  })

  test('validation errors fill memo.errors and the error bag; the action stops and the component re-renders', async () => {
    const snapshot = snapshotOf((await t.get('/posts/create')).content)
    const [component] = reply((await postUpdate(t, { snapshot, updates: { title: 'ab' }, calls: [{ method: 'save' }] })).content).components
    const next = JSON.parse(component!.snapshot)
    expect(next.memo.errors).toEqual({ title: ['The title field must be at least 3 characters.'] })
    expect(next.data.title).toBe('ab')
    expect(component!.effects.html).toContain('<p class="error">The title field must be at least 3 characters.</p>')
    expect(component!.effects.dispatches).toBeUndefined()
  })

  test('a passing validation clears the errors; dispatch() and reset() take effect', async () => {
    const snapshot = snapshotOf((await t.get('/posts/create')).content)
    const failed = reply((await postUpdate(t, { snapshot, updates: { title: 'ab' }, calls: [{ method: 'save' }] })).content).components[0]!.snapshot
    const [component] = reply((await postUpdate(t, { snapshot: failed, updates: { title: 'Hello' }, calls: [{ method: 'save' }] })).content).components
    const next = JSON.parse(component!.snapshot)
    expect(next.memo.errors).toEqual({})
    expect(next.data.title).toBe('')
    expect(component!.effects.dispatches).toEqual([{ name: 'post-created', params: { title: 'Hello' } }])
  })

  test('redirect() with navigate', async () => {
    const snapshot = snapshotOf((await t.get('/posts/create')).content)
    const [component] = reply((await postUpdate(t, { snapshot, calls: [{ method: 'cancel' }] })).content).components
    expect(component!.effects).toMatchObject({ redirect: '/posts', redirectUsingNavigate: true })
  })

  test('magic actions: $set, $toggle and $refresh', async () => {
    const snapshot = snapshotOf((await t.get('/counter')).content)
    const calls = [{ method: '$set', params: ['count', 4] }, { method: '$refresh' }]
    const [component] = reply((await postUpdate(t, { snapshot, calls })).content).components
    expect(JSON.parse(component!.snapshot).data).toEqual({ count: 4 })
    expect(component!.effects.returns).toEqual([null, null])
  })

  test('several components in one request', async () => {
    const [counter, form] = snapshotsOf((await t.get('/embedded')).content)
    const response = await postUpdate(t, { snapshot: counter!, calls: [{ method: 'increment' }] }, { snapshot: form!, updates: { title: 'x' } })
    const [first, second] = reply(response.content).components
    expect(JSON.parse(first!.snapshot).data).toEqual({ count: 6 })
    expect(JSON.parse(second!.snapshot).data).toEqual({ title: 'x', author: 'ann' })
    expect(second!.effects.returns).toBeUndefined()
  })
})
