import type { Renderable } from '@orieljs/framework'

/** A nav or settings-tab link, followed with o:navigate and marked aria-current="page" on its own page. */
export default function NavLink({ href, active, children }: { href: string; active: boolean; children?: Renderable }) {
  return (
    <a href={href} class="nav-link" aria-current={active ? 'page' : undefined} o:navigate>
      {children}
    </a>
  )
}
