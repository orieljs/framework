import { Component, input } from '@angular/core'
import { isCurrentRoute, Link, route, usePage } from '@orieljs/inertia-angular'
import { Brand } from '@/components/Brand.component'

/**
 * The guest pages: the sky, the brand with Log in and Register (except the page's own), then the glass card with the
 * page's heading and description, the status region and the form. Pages bind them (`[title]="'Log in to your
 * account'"`): a plain `title="…"` would also stay on the element, as a tooltip. The status region is always there,
 * so screen readers announce a message when an update brings it.
 */
@Component({
  selector: 'auth-layout',
  imports: [Brand, Link],
  host: { class: 'contents' },
  template: `
    <div class="sky">
      <header class="sky-header">
        <a brand href="/"></a>
        @if (page().props.auth.user === null) {
          <nav aria-label="Guest" class="flex items-center gap-2.5">
            @if (!isCurrentRoute('login')) {
              <a oLink class="btn btn-ghost" [href]="route('login')">Log in</a>
            }
            @if (!isCurrentRoute('register')) {
              <a oLink class="btn btn-sm" [href]="route('register')">Register</a>
            }
          </nav>
        }
      </header>
      <main class="mx-auto grid w-full max-w-[460px] flex-1 content-center px-5 pt-4 pb-16">
        <div class="glass grid gap-8">
          <div class="grid gap-2">
            <h1 class="text-heading font-semibold">{{ title() }}</h1>
            <p class="description">{{ description() }}</p>
          </div>
          <p role="status" class="status">{{ status() }}</p>
          <ng-content />
        </div>
      </main>
    </div>
  `,
})
export class AuthLayout {
  readonly title = input.required<string>()
  readonly description = input.required<string>()
  /** The page's status message ("A reset link will be sent ..."), shown in the card's status region. */
  readonly status = input<string>()

  protected readonly page = usePage()
  protected readonly route = route
  protected readonly isCurrentRoute = isCurrentRoute
}
