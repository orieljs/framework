import { Link } from '@orieljs/inertia-react'
import type { ComponentProps } from 'react'

type NavLinkProps = ComponentProps<typeof Link> & {
  /** aria-current: "page" on the link to the current page, "true" on the link to its section (.nav-link styles both). */
  current: 'page' | 'true' | false
}

/** A nav or settings-tab link: an Inertia visit, marked when it is current (the attribute is absent otherwise). */
export default function NavLink({ current, ...props }: NavLinkProps) {
  return <Link className="nav-link" aria-current={current || undefined} {...props} />
}
