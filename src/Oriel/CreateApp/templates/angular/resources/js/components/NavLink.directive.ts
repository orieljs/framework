import { Directive, input } from '@angular/core'
import { Link } from '@orieljs/inertia-angular'

/**
 * A sidebar link (.nav-link) or a settings tab (in .seg): `<a navLink [href]="…" [current]="…">`, an Inertia visit
 * (oLink), marked while it is current. A directive, so the <a> stays the direct child the styles expect.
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
