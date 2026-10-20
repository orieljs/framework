import { Directive, input } from '@angular/core'
import { Link } from '@orieljs/inertia-angular'

/**
 * A sidebar link or a settings tab: `<a navLink [href]="…" [current]="…">`, an Inertia visit (oLink), marked while it
 * is current. A directive, so the <a> stays the direct child the styles expect. It adds no class of its own: a sidebar
 * link carries class="nav-link"; a settings tab none (the .seg track styles its links).
 */
@Directive({
  selector: 'a[navLink]',
  hostDirectives: [{ directive: Link, inputs: ['href'] }],
  host: { '[attr.aria-current]': 'current() || null' },
})
export class NavLink {
  /** aria-current: "page" on the link to the current page, "true" on the link to its section (raised either way). */
  readonly current = input<'page' | 'true' | false>(false)
}
