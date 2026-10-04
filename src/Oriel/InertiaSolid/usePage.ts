import type { PageName, TypedPage } from '@orieljs/inertia-client'
import { useContext } from 'solid-js'
import { PageContext } from './context'

/**
 * The current page, typed by name: `usePage<'Posts/Index'>().props.posts`. The page is a store: read its fields
 * inside JSX, an effect or a memo to react to visits. Call it inside a component rendered by the Inertia app.
 */
export function usePage<N extends PageName = PageName>(): TypedPage<N> {
  const page = useContext(PageContext)
  if (page === undefined) throw new Error('usePage() must be called inside a component rendered by createInertiaApp().')
  return page as unknown as TypedPage<N>
}
