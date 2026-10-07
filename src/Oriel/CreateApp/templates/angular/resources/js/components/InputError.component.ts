import { Component, input } from '@angular/core'

/** A field's error message, rendered only when there is one. */
@Component({
  selector: 'input-error',
  // Angular renders a host element: `contents` keeps it out of the field's grid, so the markup lays out as written.
  host: { class: 'contents' },
  template: `
    @if (message()) {
      <p class="error">{{ message() }}</p>
    }
  `,
})
export class InputError {
  readonly message = input<string>()
}
