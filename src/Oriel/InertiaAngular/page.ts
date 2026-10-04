import { inject, InjectionToken, type Signal, type WritableSignal } from '@angular/core'
import type { Page } from '@inertiajs/core'
import type { PageName, TypedPage } from '@orieljs/inertia-client'

/** The current Inertia page of one application: createInertiaApp() provides it, the router's swaps write it. */
export const INERTIA_PAGE = new InjectionToken<WritableSignal<Page>>('@orieljs/inertia-angular page')

/**
 * The current page as a signal, typed by the generated page types: `usePage<'Posts/Index'>()().props.posts`.
 * Call it in an injection context (a field initializer or the constructor of a page, layout or service).
 */
export function usePage<N extends PageName = PageName>(): Signal<TypedPage<N>> {
  const page = inject(INERTIA_PAGE, { optional: true })
  if (page === null) throw new Error('usePage() needs an Inertia app: call it in a component of an app started by createInertiaApp().')
  return page.asReadonly() as unknown as Signal<TypedPage<N>>
}
