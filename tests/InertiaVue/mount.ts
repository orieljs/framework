// First: the browser globals (HTMLTitleElement included, for <Head>) must exist before @inertiajs/core loads.
import '../InertiaClient/conformance/browser'
import { createInertiaApp, router } from '@orieljs/inertia-vue'
import type { App, Component } from 'vue'

let app: App | undefined

/**
 * Starts the Inertia app on #app from the page script in the document, as an app does (createInertiaApp without
 * setup: it hydrates when #app is server-rendered). Resolves once the router has taken the page: the DOM alone is
 * not enough, the page script carries data-page too.
 */
export async function mountApp(pages: Record<string, Component>): Promise<void> {
  const ready = new Promise<void>((resolve) => {
    const off = router.on('navigate', () => {
      off()
      resolve()
    })
  })
  await createInertiaApp({
    // The official resolver type wants DefineComponent; an SFC's own DefineComponent type is narrower.
    resolve: (name) => pages[name] as never,
    withApp(vueApp) {
      app = vueApp
    },
  })
  await ready
}

/** Cancels pending visits and unmounts the app. */
export function unmountApp(): void {
  router.cancelAll()
  app?.unmount()
  app = undefined
}
