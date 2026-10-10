import type { Renderable } from '@orieljs/framework'

interface NavLinkProps {
  href: string
  /** aria-current: "page" on the link to the current page, "true" on the link to its section (.nav-link styles both). */
  current: 'page' | 'true' | false
  children?: Renderable
}

/** A nav or settings-tab link, followed with o:navigate and marked with aria-current while it is current. */
export default function NavLink({ href, current, children }: NavLinkProps) {
  return (
    <a href={href} class="nav-link" aria-current={current || undefined} o:navigate>
      {children}
    </a>
  )
}
