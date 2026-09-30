import { createForm } from '@orieljs/inertia-client'
import { describe, expect, test } from 'vitest'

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
