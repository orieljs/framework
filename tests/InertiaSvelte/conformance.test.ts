// First: the browser globals must exist before @inertiajs/core loads.
import '../InertiaClient/conformance/browser'
import { createInertiaApp, router } from '@orieljs/inertia-svelte'
import { mount, unmount } from 'svelte'
import { runConformance } from '../InertiaClient/conformance/suite'
import { resolvePage } from './app'

let app: Record<string, unknown> | undefined

runConformance({
  name: 'svelte (@orieljs/inertia-svelte)',
  async mount() {
    // The router has taken the page once 'navigate' fires; the page script alone also matches data-page="app".
    const ready = new Promise<void>((resolve) => {
      const off = router.on('navigate', () => {
        off()
        resolve()
      })
    })
    await createInertiaApp({
      resolve: resolvePage,
      setup({ el, App, props }) {
        app = mount(App, { target: el!, props })
      },
    })
    await ready
  },
  async unmount() {
    router.cancelAll()
    if (app) await unmount(app)
    app = undefined
  },
})
