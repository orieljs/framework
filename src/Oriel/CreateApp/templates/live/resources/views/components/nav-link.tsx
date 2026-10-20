import type { Renderable } from '@orieljs/framework'

interface NavLinkProps {
  href: string
  /** aria-current: "page" on the link to the current page, "true" on the link to its section (raised either way). */
  current: 'page' | 'true' | false
  /** .nav-link in the sidebar; none for a settings tab (the .seg track styles it). */
  class?: string
  children?: Renderable
}

/**
 * A sidebar link or a settings tab, followed with o:navigate and marked with aria-current while it is current. It adds
 * no class of its own: a sidebar link passes class="nav-link"; a settings tab takes none (the .seg track styles it).
 */
export default function NavLink({ href, current, class: className, children }: NavLinkProps) {
  return (
    <a href={href} class={className} aria-current={current || undefined} o:navigate>
      {children}
    </a>
  )
}
