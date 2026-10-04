import { DestroyRef, inject, signal } from '@angular/core'
import { createForm, type FormHelper } from '@orieljs/inertia-client'

/** useForm()'s result: the FormHelper API, minus subscribe (Angular tracks it through signals instead). */
export type InertiaForm<T extends Record<string, unknown>> = Omit<FormHelper<T>, 'subscribe'>

const STATE = ['data', 'defaults', 'errors', 'hasErrors', 'isDirty', 'processing', 'progress', 'wasSuccessful', 'recentlySuccessful'] as const
const METHODS = ['setData', 'setDefaults', 'reset', 'clearErrors', 'resetAndClearErrors', 'setError', 'transform', 'submit', 'get', 'post', 'put', 'patch', 'delete', 'cancel'] as const

/**
 * Inertia's form helper for Angular: `form = useForm({ title: '' })`, then `form.data.title`, `form.errors.title`,
 * `form.processing` and `form.post(route('posts.store'))`. Every state getter reads a signal, so templates (OnPush
 * and zoneless included), computed() and effect() update when the form changes. Call it in an injection context
 * (a field initializer or constructor); it stops listening when its component is destroyed. An in-flight submit is
 * not cancelled then: it may be the visit that replaced the page.
 */
export function useForm<T extends Record<string, unknown>>(data: T | (() => T)): InertiaForm<T> {
  const helper = createForm(data)
  const version = signal(0)
  const unsubscribe = helper.subscribe(() => version.update((value) => value + 1))
  inject(DestroyRef).onDestroy(unsubscribe)
  const form = {} as Record<string, unknown>
  for (const key of STATE) {
    Object.defineProperty(form, key, {
      enumerable: true,
      get: () => {
        version()
        return helper[key]
      },
    })
  }
  for (const key of METHODS) form[key] = helper[key]
  return form as unknown as InertiaForm<T>
}
