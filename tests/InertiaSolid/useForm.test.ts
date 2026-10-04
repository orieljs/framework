// First: the browser globals must exist before @inertiajs/core loads.
import '../InertiaClient/conformance/browser'
import { useForm, type SolidForm } from '@orieljs/inertia-solid'
import { createEffect, createRoot } from 'solid-js'
import { expect, test } from 'vitest'

test('reading a form field inside an effect tracks it', () => {
  const seen: string[] = []
  let form!: SolidForm<{ title: string }>
  const dispose = createRoot((dispose) => {
    form = useForm({ title: '' })
    createEffect(() => seen.push(`${form.data.title}|${form.isDirty}|${form.errors.title ?? ''}`))
    return dispose
  })
  expect(seen).toEqual(['|false|'])
  form.setData('title', 'Hello')
  expect(seen.at(-1)).toBe('Hello|true|')
  form.setError('title', 'Too short.')
  expect(seen.at(-1)).toBe('Hello|true|Too short.')
  form.reset()
  expect(seen.at(-1)).toBe('|false|Too short.')
  dispose()
})

test('the form stops notifying once its owner is disposed', () => {
  // The form lives in one root and the effect in another, so the effect outlives the form's owner.
  let form!: SolidForm<{ title: string }>
  const disposeForm = createRoot((dispose) => {
    form = useForm(() => ({ title: 'a' }))
    return dispose
  })
  let runs = 0
  const disposeEffect = createRoot((dispose) => {
    createEffect(() => {
      runs += 1
      void form.data.title
    })
    return dispose
  })
  expect(runs).toBe(1)
  form.setData('title', 'b')
  expect(runs).toBe(2)

  disposeForm()
  form.setData('title', 'c')
  expect(runs).toBe(2)
  disposeEffect()
})
