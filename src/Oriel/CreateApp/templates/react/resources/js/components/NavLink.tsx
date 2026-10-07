import { Link } from '@orieljs/inertia-react'
import type { ComponentProps } from 'react'

type NavLinkProps = ComponentProps<typeof Link> & {
  /** Marks the link as the current page (aria-current="page", which .nav-link styles). */
  active: boolean
}

/** A nav or settings-tab link: an Inertia visit, marked when it is the current page (the attribute is absent otherwise). */
export default function NavLink({ active, ...props }: NavLinkProps) {
  return <Link className="nav-link" aria-current={active ? 'page' : undefined} {...props} />
}
