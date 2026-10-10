import type { Session } from '@orieljs/contracts'

/**
 * Flash data during a Live update. The update renders in place, so a key first flashed during it (a status after an
 * action) is moved from `_flash.new` to `_flash.old`, as session().now() stores it: it shows in this response and is
 * gone on the next request. When the update redirects or navigates, its flashes stay for the next page (flash, then
 * redirect). This follows Livewire's SupportRedirects for the keys the update flashed. Unlike Livewire, which forgets
 * every key in `_flash.new` when nothing redirects, keys flashed before the update (by a middleware) are left alone.
 *
 * Call it before the update and what it returns after, with whether the update redirects. `saved: false` is for a
 * scope whose session is never saved, so never aged (Live.test()): those keys are forgotten after the render instead.
 */
export function trackFlash(session: Session | undefined, { saved = true }: { saved?: boolean } = {}): (redirected: boolean) => void {
  if (session === undefined) return () => undefined
  const before = new Set(session.get<string[]>('_flash.new', []))
  return (redirected) => {
    if (redirected) return
    const flashed = session.get<string[]>('_flash.new', [])
    const fresh = flashed.filter((key) => !before.has(key))
    if (fresh.length === 0) return
    session.put('_flash.new', flashed.filter((key) => before.has(key)))
    if (!saved) return session.forget(...fresh)
    const old = session.get<string[]>('_flash.old', [])
    session.put('_flash.old', [...old, ...fresh.filter((key) => !old.includes(key))])
  }
}
