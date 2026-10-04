import { router } from '@orieljs/inertia-client'
import { createRoot, hydrateRoot, type Root } from 'react-dom/client'
import { vi } from 'vitest'

let root: Root | undefined

/**
 * Recoverable errors React reported while hydrating the last mount (a hydration mismatch is one). Collected here
 * because Bun defines the global `reportError`, which React then uses instead of `console.error`: a spy on
 * `console.error` alone would not see them there.
 */
export const recoverableErrors: unknown[] = []

/**
 * Starts the fixture app on #app from the page script, like resources/js/app.tsx, and resolves once the router has
 * taken the page. A fresh @inertiajs/react per mount (it initializes the router once per module instance); the
 * router itself and the route table are shared. Server-rendered markup (data-server-rendered) is hydrated.
 */
export async function mountApp(): Promise<void> {
  recoverableErrors.length = 0
  vi.resetModules()
  const app = await import('./app')
  const ready = new Promise<void>((resolve) => {
    const off = router.on('navigate', () => {
      off()
      resolve()
    })
  })
  await app.createInertiaApp({
    resolve: (name) => app.pages[name]!,
    setup({ el, App, props }) {
      if (el.hasAttribute('data-server-rendered')) {
        root = hydrateRoot(el, <App {...props} />, {
          onRecoverableError: (error) => {
            recoverableErrors.push(error)
          },
        })
      } else {
        root = createRoot(el)
        root.render(<App {...props} />)
      }
    },
  })
  await ready
}

export async function unmountApp(): Promise<void> {
  router.cancelAll()
  root?.unmount()
  root = undefined
}
