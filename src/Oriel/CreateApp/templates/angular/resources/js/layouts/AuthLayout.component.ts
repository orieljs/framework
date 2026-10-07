import { Component, input } from '@angular/core'

/**
 * The column of the auth pages: the page's title and description, then the page's status and form. Pages bind both
 * (`[title]="'Log in to your account'"`): a plain `title="…"` would also stay on the element, as a tooltip.
 */
@Component({
  selector: 'auth-layout',
  host: { class: 'contents' },
  template: `
    <main class="mx-auto grid w-full max-w-md gap-8 px-5 py-20">
      <div class="grid gap-2">
        <h1 class="text-heading font-semibold">{{ title() }}</h1>
        <p class="text-dim">{{ description() }}</p>
      </div>
      <ng-content />
    </main>
  `,
})
export class AuthLayout {
  readonly title = input.required<string>()
  readonly description = input.required<string>()
}
