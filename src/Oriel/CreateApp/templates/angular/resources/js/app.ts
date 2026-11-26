import { createInertiaApp, route, router } from '@orieljs/inertia-angular'
import { initializeAppearance } from '@/appearance'
import { initializeMenus } from '@/menus'

const appName = import.meta.env.VITE_APP_NAME || 'Oriel'

initializeAppearance()
initializeMenus()

// Logging out clears the history Inertia encrypted (the two-factor page's setup key and codes), so Back can't show them.
router.on('before', (event) => {
  if (event.detail.visit.url.pathname === new URL(route('logout'), window.location.href).pathname) router.clearHistory()
})

createInertiaApp({
  pages: './pages',
  // Formats the titles the pages set (PageTitleService, through Angular's Title service).
  title: (title) => (title ? `${title} – ${appName}` : appName),
})
