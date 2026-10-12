import { Component, inject } from '@angular/core'
import { route, usePage } from '@orieljs/inertia-angular'
import { AppearanceSwitch } from '@/components/AppearanceSwitch.component'
import { Brand } from '@/components/Brand.component'
import { Icon } from '@/components/Icon.component'
import { SidebarNav } from '@/components/SidebarNav.component'
import { UserMenu } from '@/components/UserMenu.component'
import { PageTitleService } from '@/services/page-title.service'

/**
 * The signed-in pages' frame: the sidebar (brand, navigation), the top bar (the phone's menu, the breadcrumb, the
 * Light / Dark / System switch, the user menu), then the page. Pages set it with `static layout`, so it stays mounted
 * while visits swap the page inside it; the breadcrumb shows the title the page set with PageTitleService.
 */
@Component({
  selector: 'app-layout',
  imports: [AppearanceSwitch, Brand, Icon, SidebarNav, UserMenu],
  host: { class: 'contents' },
  template: `
    <div class="shell">
      <aside class="sidebar">
        <a brand [href]="route('dashboard')"></a>
        <sidebar-nav />
      </aside>
      <div class="shell-main">
        <header class="topbar">
          <details class="menu lg:hidden" data-menu="navigation">
            <summary class="btn btn-quiet btn-icon">
              <svg icon="menu"></svg>
              <span class="sr-only">Menu</span>
            </summary>
            <div class="menu-panel menu-panel-start">
              <sidebar-nav />
            </div>
          </details>
          <nav aria-label="Breadcrumb" class="crumbs">
            <ol>
              <li>
                <a [href]="route('dashboard')">{{ page().props.name }}</a>
              </li>
              <li>{{ title() }}</li>
            </ol>
          </nav>
          <appearance-switch icons />
          <user-menu />
        </header>
        <main class="page">
          <ng-content />
        </main>
      </div>
    </div>
  `,
})
export class AppLayout {
  protected readonly page = usePage()
  protected readonly title = inject(PageTitleService).value
  protected readonly route = route
}
