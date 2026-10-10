import { createInertiaApp } from '@orieljs/inertia-react'

const appName = import.meta.env.VITE_APP_NAME || 'Oriel'

createInertiaApp({
  pages: './pages',
  title: (title) => (title ? `${title} – ${appName}` : appName),
})
