// First: the browser globals must exist before @inertiajs/core loads.
import '../InertiaClient/conformance/browser'
// Angular's own packages ship partial declarations: @angular/compiler links them at runtime under Vitest.
import '@angular/compiler'
import type { ApplicationRef } from '@angular/core'
import { createInertiaApp, router, type PageComponent } from '@orieljs/inertia-angular'
import { runConformance } from '../InertiaClient/conformance/suite'
import Deferred from './pages/Deferred.component'
import Form from './pages/Form.component'
import Home from './pages/Home.component'
import Other from './pages/Other.component'

const pages: Record<string, PageComponent> = { 'Conformance/Home': Home, 'Conformance/Other': Other, 'Conformance/Deferred': Deferred, 'Conformance/Form': Form }
let app: ApplicationRef | undefined

runConformance({
  name: 'angular (@orieljs/inertia-angular)',
  async mount() {
    const ready = new Promise<void>((resolve) => {
      const off = router.on('navigate', () => {
        off()
        resolve()
      })
    })
    app = await createInertiaApp({ resolve: (name) => pages[name]!, progress: false })
    await ready
  },
  async unmount() {
    router.cancelAll()
    app?.destroy()
    app = undefined
  },
})
