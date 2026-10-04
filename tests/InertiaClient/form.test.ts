import { router, type Page } from '@inertiajs/core'
import { createForm } from '@orieljs/inertia-client'
import { afterEach, describe, expect, test, vi } from 'vitest'

// Submitting goes through the real router: tests/InertiaClient/conformance covers it end to end.
describe('createForm() state', () => {
  test('setData by key, object or callback, and isDirty against the defaults', () => {
    const form = createForm({ title: '', meta: { tags: [] as string[] } })
    expect(form.isDirty).toBe(false)
    form.setData('title', 'Hello')
    form.setData({ meta: { tags: ['a'] } })
    form.setData((data) => ({ ...data, title: `${data.title}!` }))
    expect(form.data).toEqual({ title: 'Hello!', meta: { tags: ['a'] } })
    expect(form.isDirty).toBe(true)
  })

  test('reset() restores the defaults, all or some fields', () => {
    const form = createForm({ title: 'a', body: 'b' })
    form.setData({ title: 'x', body: 'y' })
    form.reset('title')
    expect(form.data).toEqual({ title: 'a', body: 'y' })
    form.reset()
    expect(form.data).toEqual({ title: 'a', body: 'b' })
  })

  test('setDefaults() makes the current (or given) data the new defaults', () => {
    const form = createForm({ title: 'a' })
    form.setData('title', 'b')
    form.setDefaults()
    expect(form.isDirty).toBe(false)
    form.setDefaults('title', 'c')
    form.reset()
    expect(form.data.title).toBe('c')
  })

  test('setError() and clearErrors()', () => {
    const form = createForm({ title: '', body: '' })
    form.setError('title', 'Required')
    form.setError({ body: 'Too short' })
    expect(form.errors).toEqual({ title: 'Required', body: 'Too short' })
    expect(form.hasErrors).toBe(true)
    form.clearErrors('title')
    expect(form.errors).toEqual({ body: 'Too short' })
    form.resetAndClearErrors()
    expect(form.hasErrors).toBe(false)
  })

  test('a data callback is re-run on reset()', () => {
    let calls = 0
    const form = createForm(() => ({ n: ++calls }))
    form.reset()
    expect(form.data).toEqual({ n: 2 })
  })

  test('subscribers hear every change until they unsubscribe', () => {
    const form = createForm({ title: '' })
    let heard = 0
    const stop = form.subscribe(() => heard++)
    form.setData('title', 'a')
    form.setError('title', 'x')
    stop()
    form.clearErrors()
    expect(heard).toBe(2)
  })

  test('isDirty compares blobs by identity and dates by time', () => {
    const file = new Blob(['a'])
    const form = createForm({ file, when: new Date(1000) })
    expect(form.isDirty).toBe(false)
    form.setData('when', new Date(1000))
    expect(form.isDirty).toBe(false)
    form.setData('when', new Date(2000))
    expect(form.isDirty).toBe(true)
    form.reset()
    form.setData('file', new Blob(['b']))
    expect(form.isDirty).toBe(true)
  })
})

// Dotted keys work at run time, as in Inertia's useForm; FormHelper types top-level keys only, hence the casts.
const path = (key: string) => key as never

describe('createForm() copies on write', () => {
  test('setData with a dotted key copies the objects along the path and shares the rest', () => {
    const form = createForm({ user: { name: 'Ann', tags: ['a'] }, other: { keep: true } })
    const before = form.data
    form.setData(path('user.name'), 'Bea')
    expect(form.data.user.name).toBe('Bea')
    expect(form.data).not.toBe(before)
    expect(form.data.user).not.toBe(before.user)
    expect(before.user.name).toBe('Ann')
    expect(form.data.user.tags).toBe(before.user.tags)
    expect(form.data.other).toBe(before.other)
  })

  test('a dotted key into an array copies the array', () => {
    const form = createForm({ items: [{ qty: 1 }, { qty: 2 }] })
    const before = form.data.items
    form.setData(path('items.1.qty'), 5)
    expect(Array.isArray(form.data.items)).toBe(true)
    expect(form.data.items).not.toBe(before)
    expect(form.data.items[1]).toEqual({ qty: 5 })
    expect(before[1]).toEqual({ qty: 2 })
    expect(form.data.items[0]).toBe(before[0])
  })

  test('reset() of a dotted field copies too', () => {
    const form = createForm({ user: { name: 'Ann', email: 'a@b.c' } })
    form.setData(path('user.name'), 'Bea')
    const before = form.data.user
    form.reset(path('user.name'))
    expect(form.data.user).toEqual({ name: 'Ann', email: 'a@b.c' })
    expect(form.data.user).not.toBe(before)
    expect(before.name).toBe('Bea')
  })
})

describe('createForm() submit flags', () => {
  afterEach(() => vi.restoreAllMocks())

  test('a new submit resets wasSuccessful and tells subscribers, even when onBefore cancels the visit', async () => {
    const form = createForm({ title: '' })
    const post = vi.spyOn(router, 'post')
    post.mockImplementationOnce((_url, _data, options) => void options?.onSuccess?.({} as Page))
    form.post('/posts')
    await vi.waitFor(() => expect(form.wasSuccessful).toBe(true))
    const seen: boolean[] = []
    form.subscribe(() => seen.push(form.wasSuccessful))
    post.mockImplementationOnce((_url, _data, options) => void options?.onBefore?.({} as never))
    form.post('/posts', { onBefore: () => false })
    expect(form.wasSuccessful).toBe(false)
    expect(form.recentlySuccessful).toBe(false)
    expect(seen).toEqual([false])
  })
})
