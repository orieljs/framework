import { Component } from '@angular/core'
import { isCurrentRoute, Link, route, usePage } from '@orieljs/inertia-angular'

/** The settings pages' heading and tabs, inside AppLayout: `static layout = [AppLayout, SettingsLayout]`. */
@Component({
  selector: 'settings-layout',
  imports: [Link],
  host: { class: 'contents' },
  template: `
    <div class="grid gap-8">
      <div class="grid gap-2">
        <h1 class="text-heading font-semibold">Settings</h1>
        <p class="text-dim">Manage your profile and account settings</p>
      </div>
      <nav aria-label="Settings" class="flex gap-5">
        <a oLink [href]="route('profile.edit')" class="nav-link" [attr.aria-current]="current('profile.edit')">Profile</a>
        <a oLink [href]="route('password.edit')" class="nav-link" [attr.aria-current]="current('password.edit')">Password</a>
      </nav>
      <div class="grid gap-8">
        <ng-content />
      </div>
    </div>
  `,
})
export class SettingsLayout {
  protected readonly page = usePage()
  protected readonly route = route

  /** `aria-current="page"` on the tab of the current route (null leaves the attribute out). */
  protected current(name: string): 'page' | null {
    // Reading the page signal re-renders the tabs after every visit, when the URL has changed.
    this.page()
    return isCurrentRoute(name) ? 'page' : null
  }
}
