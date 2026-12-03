import { createInertiaApp, route, router } from '@orieljs/inertia-solid'
import { initializeAppearance } from '@/appearance'
import { initializeMenus } from '@/menus'

const appName = import.meta.env.VITE_APP_NAME || 'Oriel'

initializeAppearance()
initializeMenus()

// Logging out clears the history your app encrypts (history.encrypt in config/inertia.ts, or inertia.encrypt on a route),
// so Back can't decrypt it.
router.on('before', (event) => {
  if (event.detail.visit.url.pathname === new URL(route('logout'), window.location.href).pathname) router.clearHistory()
})

createInertiaApp({
  pages: './pages',
  title: (title) => (title ? `${title} – ${appName}` : appName),
})
