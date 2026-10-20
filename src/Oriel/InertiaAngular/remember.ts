import { effect, signal, type WritableSignal } from '@angular/core'
import { router } from '@inertiajs/core'

/**
 * Inertia's useRemember: a writable signal whose value is kept in the browser history entry under `key`, so going
 * back to the page starts from it: `step = useRemember(1, 'Wizard/step')`, then `step.set(2)`. Give each remembered
 * value on a page its own key. Call it in an injection context.
 */
export function useRemember<T>(initialState: T, key?: string): WritableSignal<T> {
  const restored = router.restore<T>(key)
  const state = signal<T>(restored !== undefined ? structuredClone(restored) : initialState)
  effect(() => router.remember(structuredClone(state()), key))
  return state
}
