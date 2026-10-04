import { usePage as inertiaUsePage } from '@inertiajs/vue3'
import type { PageName, TypedPage } from '@orieljs/inertia-client'

/**
 * The current page: the official reactive page object (read it in templates, computed() or watch()), typed by the
 * generated page types. `usePage<'Posts/Index'>().props` has that page's props, the shared props and `errors`.
 */
export function usePage<N extends PageName = PageName>(): TypedPage<N> {
  return inertiaUsePage() as unknown as TypedPage<N>
}
