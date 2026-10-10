import { Component } from '@angular/core'
import { isCurrentRoute, Link, route, usePage } from '@orieljs/inertia-angular'

/**
 * The layout of the signed-in pages: the nav (Dashboard, Settings, the user's name, Log out), then the page. Pages
 * set it with `static layout`, so it stays mounted while visits swap the page inside it.
 */
@Component({
  selector: 'app-layout',
  imports: [Link],
  host: { class: 'contents' },
  template: `
    <header>
      <nav aria-label="Main" class="mx-auto flex w-full max-w-page items-center gap-5 px-5 py-5">
        <a oLink [href]="route('dashboard')" class="nav-link" [attr.aria-current]="current('page', 'dashboard')">Dashboard</a>
        <a oLink [href]="route('profile.edit')" class="nav-link" [attr.aria-current]="current('true', 'profile.edit', 'password.edit')">Settings</a>
        <span class="ml-auto text-dim">{{ page().props.auth.user?.name }}</span>
        <button oLink [href]="route('logout')" method="post" class="btn btn-secondary">Log out</button>
      </nav>
    </header>
    <main class="mx-auto w-full max-w-page px-5 py-20">
      <ng-content />
    </main>
  `,
})
export class AppLayout {
  protected readonly page = usePage()
  protected readonly route = route

  /**
   * aria-current on the link of the current route: "page" for a page, "true" for the link to a section (Settings).
   * Null leaves the attribute out.
   */
  protected current(value: 'page' | 'true', ...names: string[]): 'page' | 'true' | null {
    // Reading the page signal re-renders the nav after every visit, when the URL has changed.
    this.page()
    return isCurrentRoute(...names) ? value : null
  }
}
