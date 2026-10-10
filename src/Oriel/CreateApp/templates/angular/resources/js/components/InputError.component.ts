import { Component, input } from '@angular/core'

/**
 * A field's error message, rendered only when there is one. Its id is what the input's aria-describedby names; pages
 * bind it (`[id]="'email-error'"`): a plain `id="…"` would also stay on the host element.
 */
@Component({
  selector: 'input-error',
  // Angular renders a host element: `contents` keeps it out of the field's grid, so the markup lays out as written.
  host: { class: 'contents' },
  template: `
    @if (message()) {
      <p class="error" [attr.id]="id() ?? null">{{ message() }}</p>
    }
  `,
})
export class InputError {
  readonly id = input<string>()
  readonly message = input<string>()
}
