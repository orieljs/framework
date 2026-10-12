import { createInertiaApp } from '@orieljs/inertia-solid'
import { initializeAppearance } from '@/appearance'
import { initializeMenus } from '@/menus'

const appName = import.meta.env.VITE_APP_NAME || 'Oriel'

initializeAppearance()
initializeMenus()

createInertiaApp({
  pages: './pages',
  title: (title) => (title ? `${title} – ${appName}` : appName),
})
