import { createInertiaApp } from '@orieljs/inertia-angular'

const appName = import.meta.env.VITE_APP_NAME || 'Oriel'

createInertiaApp({
  pages: './pages',
  // Formats the titles the pages set with Angular's Title service.
  title: (title) => (title ? `${title} – ${appName}` : appName),
})
