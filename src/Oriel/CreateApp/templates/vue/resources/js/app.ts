import { createInertiaApp } from '@orieljs/inertia-vue'

const appName = import.meta.env.VITE_APP_NAME || 'Oriel'

createInertiaApp({
  pages: './pages',
  title: (title) => (title ? `${title} – ${appName}` : appName),
  // v-focus focuses a field when its page mounts, also after a visit from another page, where autofocus does nothing.
  withApp: (app) => {
    app.directive('focus', { mounted: (element: HTMLElement) => element.focus() })
  },
})
