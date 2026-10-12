import { createInertiaApp } from '@orieljs/inertia-svelte'
import { initializeAppearance } from '@/appearance'
import { initializeMenus } from '@/menus'

initializeAppearance()
initializeMenus()

createInertiaApp({ pages: './pages' })
