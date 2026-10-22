/**
 * The Light / Dark / System setting in the browser, for every kit (each wraps it for its framework). The choice is a
 * cookie the server reads before it renders (HandleAppearance), mirrored to localStorage; the class `dark` on <html>
 * applies it. Nothing here runs on import, so server-side rendering can import it.
 */

/** The choices on Settings → Appearance. New apps start on System. */
export type Appearance = 'light' | 'dark' | 'system'

export const APPEARANCES: readonly Appearance[] = ['light', 'dark', 'system']

const NAME = 'appearance'
const listeners = new Set<(appearance: Appearance) => void>()
let following = false

const parse = (value: string | null | undefined): Appearance | undefined =>
  APPEARANCES.find((appearance) => appearance === value)
const systemIsDark = (): boolean => window.matchMedia('(prefers-color-scheme: dark)').matches

function cookie(): Appearance | undefined {
  const pair = document.cookie.split('; ').find((entry) => entry.startsWith(`${NAME}=`))
  return parse(pair?.slice(NAME.length + 1))
}

function stored(): Appearance | undefined {
  try {
    return parse(localStorage.getItem(NAME))
  } catch {
    return undefined
  }
}

function setCookie(appearance: Appearance): void {
  document.cookie = `${NAME}=${appearance}; path=/; max-age=31536000; SameSite=Lax`
}

function remember(appearance: Appearance): void {
  setCookie(appearance)
  try {
    localStorage.setItem(NAME, appearance)
  } catch {
    // Storage can be off (a private window): the cookie still carries the choice.
  }
}

/** The appearance this browser holds: the cookie, else localStorage, else System. */
export function getAppearance(): Appearance {
  return cookie() ?? stored() ?? 'system'
}

/** Sets `dark` on <html> for Dark, and for System while the system is dark. */
export function applyAppearance(appearance: Appearance): void {
  document.documentElement.classList.toggle(
    'dark',
    appearance === 'dark' || (appearance === 'system' && systemIsDark()),
  )
}

/** Remembers the choice for a year, applies it, and tells every switch on the page. */
export function setAppearance(appearance: Appearance): void {
  remember(appearance)
  applyAppearance(appearance)
  for (const listener of listeners) listener(appearance)
}

/** Calls `listener` after each change; returns the function that stops it (a store's subscribe). */
export function onAppearanceChange(listener: (appearance: Appearance) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Once per page, from the kit's browser entry: applies the stored appearance (restoring the cookie from localStorage
 * if it went missing), follows a choice made in another tab, and, while the choice is System, follows the system
 * setting when it changes.
 */
export function initializeAppearance(): void {
  if (following) return
  following = true
  const saved = stored()
  if (cookie() === undefined && saved !== undefined) remember(saved)
  applyAppearance(getAppearance())
  window.addEventListener('storage', (event) => {
    const appearance = event.key === NAME ? parse(event.newValue) : undefined
    if (appearance === undefined) return
    // The browser can tell this tab of the other tab's storage write before its cookie write, and getAppearance()
    // reads the cookie first: write it here too, so the switches told below read the new choice.
    setCookie(appearance)
    applyAppearance(appearance)
    for (const listener of listeners) listener(appearance)
  })
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (getAppearance() === 'system') applyAppearance('system')
  })
}
