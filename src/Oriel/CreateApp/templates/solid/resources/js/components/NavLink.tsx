import { isCurrentRoute, Link, usePage, type RouteName } from '@orieljs/inertia-solid'
import type { JSX } from 'solid-js'

interface NavLinkProps {
  href: string
  /** The routes that make this link the current one. */
  routes: RouteName[]
  /** aria-current while it is current: "page" (the default), or "true" on the link to a section (raised either way). */
  current?: 'page' | 'true'
  class?: string
  children?: JSX.Element
}

/**
 * A sidebar link or a settings tab: an Inertia visit, marked while one of its routes is current. It adds no class of
 * its own: a sidebar link passes class="nav-link"; a settings tab takes none (the .seg track styles its links).
 */
export default function NavLink(props: NavLinkProps) {
  const page = usePage()
  // Reading page.url re-checks the link after every visit: the layouts holding it stay mounted between pages.
  const current = () => (page.url !== '' && isCurrentRoute(...props.routes) ? (props.current ?? 'page') : undefined)

  return (
    <Link href={props.href} class={props.class} aria-current={current()}>
      {props.children}
    </Link>
  )
}
