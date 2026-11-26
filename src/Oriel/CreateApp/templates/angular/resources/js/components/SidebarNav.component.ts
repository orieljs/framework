import { Component } from '@angular/core'
import { isCurrentRoute, route, usePage } from '@orieljs/inertia-angular'
import { Icon } from '@/components/Icon.component'
import { NavLink } from '@/components/NavLink.directive'

/** The app's navigation, in the sidebar and in the phone's menu: Dashboard and Settings, then the Oriel links. */
@Component({
  selector: 'sidebar-nav',
  imports: [Icon, NavLink],
  // `contents` keeps the host element out of the sidebar's grid: the two navs are its rows.
  host: { class: 'contents' },
  template: `
    <nav aria-label="Main" class="side-nav">
      <a navLink class="nav-link" [href]="route('dashboard')" [current]="isCurrent('dashboard') && 'page'"><svg icon="dashboard"></svg>Dashboard</a>
      <a navLink class="nav-link" [href]="route('profile.edit')" [current]="isCurrent('profile.edit', 'password.edit', 'two-factor.show', 'appearance.edit') && 'true'">
        <svg icon="settings"></svg>Settings
      </a>
    </nav>
    <nav aria-label="Resources" class="side-nav-end">
      <a class="nav-link" href="https://orieljs.vercel.app/docs"><svg icon="docs"></svg>Documentation</a>
      <a class="nav-link" href="https://www.npmjs.com/package/@orieljs/framework"><svg icon="repository"></svg>Repository</a>
    </nav>
  `,
})
export class SidebarNav {
  private readonly page = usePage()
  protected readonly route = route

  protected isCurrent(...names: string[]): boolean {
    // Reading the page signal re-renders the links after every visit, when the URL has changed.
    this.page()
    return isCurrentRoute(...names)
  }
}
