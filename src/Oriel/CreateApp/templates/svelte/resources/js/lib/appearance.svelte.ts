import { page } from '@orieljs/inertia-svelte'
import { getAppearance, onAppearanceChange, setAppearance, type Appearance } from '@/appearance'

/**
 * The Light / Dark / System setting and its setter, for a component to call while it starts. `current` begins as the
 * server rendered it (the shared `appearance` prop, the cookie's value), so hydration matches. Once mounted it reads
 * the browser's own choice (the cookie, else localStorage), then follows every change on the page.
 */
export function useAppearance(): { readonly current: Appearance; set: (appearance: Appearance) => void } {
  let current = $state<Appearance>(page.props.appearance)

  $effect(() => {
    current = getAppearance()
    return onAppearanceChange((appearance) => (current = appearance))
  })

  return {
    get current() {
      return current
    },
    set: setAppearance,
  }
}
