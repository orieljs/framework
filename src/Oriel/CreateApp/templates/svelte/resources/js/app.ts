import { createInertiaApp, route, router } from '@orieljs/inertia-svelte'
import { initializeAppearance } from '@/appearance'
import { initializeMenus } from '@/menus'

initializeAppearance()
initializeMenus()

// Logging out clears the history Inertia encrypted (the two-factor page's setup key and codes), so Back can't show them.
router.on('before', (event) => {
  if (event.detail.visit.url.pathname === new URL(route('logout'), window.location.href).pathname) router.clearHistory()
})

createInertiaApp({ pages: './pages' })
