import { raw, vite } from '@orieljs/framework'
import { appearance } from '../../../app/Http/Middleware/HandleAppearance'

// Runs before the stylesheet, so a System page is dark from its first paint when the system is.
const followSystem = "if(window.matchMedia('(prefers-color-scheme: dark)').matches)document.documentElement.classList.add('dark')"

/** The class for <html>: `dark` when the user chose Dark (System adds it in the browser, Light never does). */
export function appearanceClass(): string | undefined {
  return appearance() === 'dark' ? 'dark' : undefined
}

/**
 * The inline script of a System page, first in <head>; nothing for Light and Dark, which the server settles. It carries
 * the request's CSP nonce when the app sets one (vite().useCspNonce()), like the tags vite() writes.
 */
export default function AppearanceScript() {
  return appearance() === 'system' ? <script nonce={vite().cspNonce()}>{raw(followSystem)}</script> : null
}
