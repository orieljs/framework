import { createInertiaApp } from '@orieljs/inertia-angular'
import { initializeAppearance } from '@/appearance'
import { initializeMenus } from '@/menus'

const appName = import.meta.env.VITE_APP_NAME || 'Oriel'

initializeAppearance()
initializeMenus()

createInertiaApp({
  pages: './pages',
  // Formats the titles the pages set (PageTitleService, through Angular's Title service).
  title: (title) => (title ? `${title} – ${appName}` : appName),
})
