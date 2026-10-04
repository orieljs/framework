// An SSR entry like an app's resources/js/ssr.tsx: on the server, createInertiaApp resolves to the page renderer.
import { createInertiaApp } from '@orieljs/inertia-solid'
import { pages } from './pages'

export default await createInertiaApp({ resolve: (name) => pages[name]! })
