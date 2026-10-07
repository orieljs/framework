import { isCurrentRoute, Link, usePage, type RouteName } from '@orieljs/inertia-solid'
import type { JSX } from 'solid-js'

interface NavLinkProps {
  href: string
  /** The routes that make this link the current one. */
  routes: RouteName[]
  children?: JSX.Element
}

/** A nav or settings-tab link: a client-side visit, marked aria-current="page" while one of its routes is current. */
export default function NavLink(props: NavLinkProps) {
  const page = usePage()
  // Reading page.url re-checks the link after every visit: the layouts holding it stay mounted between pages.
  const current = () => (page.url !== '' && isCurrentRoute(...props.routes) ? 'page' : undefined)

  return (
    <Link href={props.href} class="nav-link" aria-current={current()}>
      {props.children}
    </Link>
  )
}
