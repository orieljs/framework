import { createInertiaApp, router, type CreateInertiaAppOptions, type PageModule } from '@orieljs/inertia-solid'

/**
 * Mounts the Inertia app on the current document with `pages`, and waits until the router has taken the first
 * page (it fires navigate; the page script alone is not enough). Resolves to a function that unmounts it.
 * Import ../InertiaClient/conformance/browser before this module.
 */
export async function mountApp(pages: Record<string, PageModule>, options: Omit<CreateInertiaAppOptions, 'resolve'> = {}): Promise<() => void> {
  const ready = new Promise<void>((resolve) => {
    const off = router.on('navigate', () => {
      off()
      resolve()
    })
  })
  const unmount = (await createInertiaApp({ resolve: (name) => pages[name]!, progress: false, ...options })) as () => void
  await ready
  return () => {
    router.cancelAll()
    unmount()
  }
}
