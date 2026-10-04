import { createForm, type FormHelper } from '@orieljs/inertia-client'
import { createSignal, getOwner, onCleanup } from 'solid-js'

/** The form helper as a Solid signal source: reading a field inside JSX or an effect tracks it. */
export type SolidForm<T extends Record<string, unknown>> = Omit<FormHelper<T>, 'subscribe'>

const STATE = ['data', 'defaults', 'errors', 'hasErrors', 'isDirty', 'processing', 'progress', 'wasSuccessful', 'recentlySuccessful'] as const

/**
 * A form bound to the Inertia router: `const form = useForm({ title: '' })`, then `form.data.title`,
 * `form.setData('title', value)`, `form.post(route('posts.store'))`, `form.errors.title`, `form.processing`.
 * Built on @orieljs/inertia-client's createForm (no remember, no Precognition). Reading a field is reactive.
 */
export function useForm<T extends Record<string, unknown>>(initial: T | (() => T)): SolidForm<T> {
  const helper = createForm(initial)
  const [version, bump] = createSignal(undefined, { equals: false })
  const unsubscribe = helper.subscribe(() => bump())
  if (getOwner() !== null) onCleanup(unsubscribe)

  const form = {} as Record<string, unknown>
  for (const key of STATE) {
    Object.defineProperty(form, key, {
      enumerable: true,
      get() {
        version()
        return helper[key]
      },
    })
  }
  for (const key of ['setData', 'setDefaults', 'reset', 'clearErrors', 'resetAndClearErrors', 'setError', 'transform', 'submit', 'get', 'post', 'put', 'patch', 'delete', 'cancel'] as const) {
    form[key] = helper[key]
  }
  return form as unknown as SolidForm<T>
}
