import { usePage } from '@orieljs/inertia-vue'
import { onBeforeUnmount, onMounted, readonly, ref, type Ref } from 'vue'
import { getAppearance, onAppearanceChange, setAppearance, type Appearance } from '@/appearance'

/**
 * The Light / Dark / System setting and its setter. It starts from the cookie's value the server rendered (the shared
 * `appearance` prop), so hydration matches, then follows every change on the page.
 */
export function useAppearance(): { appearance: Readonly<Ref<Appearance>>; setAppearance: (appearance: Appearance) => void } {
  const appearance = ref<Appearance>(usePage().props.appearance)
  let stop: (() => void) | undefined

  onMounted(() => {
    appearance.value = getAppearance()
    stop = onAppearanceChange((value) => {
      appearance.value = value
    })
  })
  onBeforeUnmount(() => stop?.())

  return { appearance: readonly(appearance), setAppearance }
}
