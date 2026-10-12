import { usePage } from '@orieljs/inertia-solid'
import { createSignal, onCleanup, onMount, type Accessor } from 'solid-js'
import { getAppearance, onAppearanceChange, setAppearance, type Appearance } from '@/appearance'

/**
 * The Light / Dark / System setting and its setter. It starts from the cookie's value the server rendered (the
 * shared `appearance` prop), so hydration matches; then every switch on the page follows a change.
 */
export function useAppearance(): [Accessor<Appearance>, (appearance: Appearance) => void] {
  const page = usePage()
  const [appearance, setCurrent] = createSignal<Appearance>(page.props.appearance)

  onMount(() => {
    setCurrent(getAppearance())
    onCleanup(onAppearanceChange(setCurrent))
  })

  return [appearance, setAppearance]
}
