import { Link } from '@orieljs/inertia-react'
import type { ComponentProps } from 'react'

type NavLinkProps = ComponentProps<typeof Link> & {
  /** aria-current: "page" on the link to the current page, "true" on the link to its section (raised either way). */
  current: 'page' | 'true' | false
}

/**
 * A sidebar link or a settings tab: an Inertia visit, marked while it is current. It adds no class of its own: a
 * sidebar link passes className="nav-link"; a settings tab takes none (the .seg track styles its links).
 */
export default function NavLink({ current, ...props }: NavLinkProps) {
  return <Link aria-current={current || undefined} {...props} />
}
