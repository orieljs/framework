import { router } from '@inertiajs/core'
import { createEffect, createSignal, type Accessor, type Setter } from 'solid-js'
import { isServer } from 'solid-js/web'

/**
 * Inertia's useRemember: a signal whose value is kept in the browser history entry under `key`, so going back to the
 * page (or making it again in the same entry) starts from it. `const [step, setStep] = useRemember(1, 'Wizard/step')`.
 * Give each remembered value on a page its own key.
 */
export function useRemember<T>(initialState: T, key?: string): [Accessor<T>, Setter<T>] {
  const restored = isServer ? undefined : router.restore<T>(key)
  const [state, setState] = createSignal<T>(restored !== undefined ? structuredClone(restored) : initialState)
  if (!isServer) createEffect(() => router.remember(structuredClone(state()), key))
  return [state, setState]
}
