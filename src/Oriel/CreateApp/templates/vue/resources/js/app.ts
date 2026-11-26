import { createInertiaApp, route, router } from '@orieljs/inertia-vue'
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
  title: (title) => (title ? `${title} – ${appName}` : appName),
  // v-focus focuses a field when its page mounts, also after a visit from another page, where autofocus does nothing.
  withApp: (app) => {
    app.directive('focus', { mounted: (element: HTMLElement) => element.focus() })
  },
})
