import { createInertiaApp, route, router } from '@orieljs/inertia-svelte'
import { initializeAppearance } from '@/appearance'
import { initializeMenus } from '@/menus'

initializeAppearance()
initializeMenus()

// Logging out clears the history your app encrypts (history.encrypt in config/inertia.ts, or inertia.encrypt on a route),
// so Back can't decrypt it.
router.on('before', (event) => {
  if (event.detail.visit.url.pathname === new URL(route('logout'), window.location.href).pathname) router.clearHistory()
})

createInertiaApp({ pages: './pages' })
