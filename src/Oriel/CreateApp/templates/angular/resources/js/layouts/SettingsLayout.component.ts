import { Component } from '@angular/core'
import { isCurrentRoute, route, usePage } from '@orieljs/inertia-angular'
import { NavLink } from '@/components/NavLink.directive'

/**
 * The settings pages, inside AppLayout (`static layout = [AppLayout, SettingsLayout]`): the heading, the Profile,
 * Password, Two-factor and Appearance tabs, then the sections.
 */
@Component({
  selector: 'settings-layout',
  imports: [NavLink],
  host: { class: 'contents' },
  template: `
    <div class="grid gap-1">
      <h1 class="title">Settings</h1>
      <p class="description">Manage your profile and account settings</p>
    </div>
    <nav aria-label="Settings" class="seg">
      <a navLink [href]="route('profile.edit')" [current]="isCurrent('profile.edit') && 'page'">Profile</a>
      <a navLink [href]="route('password.edit')" [current]="isCurrent('password.edit') && 'page'">Password</a>
      <a navLink [href]="route('two-factor.show')" [current]="isCurrent('two-factor.show') && 'page'">Two-factor</a>
      <a navLink [href]="route('appearance.edit')" [current]="isCurrent('appearance.edit') && 'page'">Appearance</a>
    </nav>
    <ng-content />
  `,
})
export class SettingsLayout {
  private readonly page = usePage()
  protected readonly route = route

  protected isCurrent(name: string): boolean {
    // Reading the page signal re-renders the tabs after every visit, when the URL has changed.
    this.page()
    return isCurrentRoute(name)
  }
}
