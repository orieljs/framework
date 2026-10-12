import { usePage } from '@orieljs/inertia-react'
import { useSyncExternalStore } from 'react'
import { getAppearance, onAppearanceChange, setAppearance, type Appearance } from '@/appearance'

/**
 * The Light / Dark / System setting and its setter. The server renders the cookie's value (the shared `appearance`
 * prop), so hydration matches; every switch on the page follows a change.
 */
export function useAppearance(): [Appearance, (appearance: Appearance) => void] {
  const { appearance } = usePage().props
  return [useSyncExternalStore(onAppearanceChange, getAppearance, () => appearance), setAppearance]
}
