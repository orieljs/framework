import { usePage as useInertiaPage } from '@inertiajs/react'
import type { PageName, TypedPage } from '@orieljs/inertia-client'

/**
 * The current page, typed by its name: usePage<'Posts/Index'>().props holds that page's props, the shared props and
 * the validation errors (the types `oriel inertia:types` generates). The same page object as @inertiajs/react's
 * usePage(), so the component re-renders on every visit.
 */
export function usePage<N extends PageName = PageName>(): TypedPage<N> {
  return useInertiaPage() as unknown as TypedPage<N>
}
