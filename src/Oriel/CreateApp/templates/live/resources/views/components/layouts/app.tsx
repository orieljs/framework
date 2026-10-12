import { config, route, type Renderable } from '@orieljs/framework'
import { appearanceClass } from '../../partials/appearance'
import Head from '../../partials/head'
import AppearanceSwitch from '../appearance-switch'
import Brand from '../brand'
import Icon from '../icon'
import SidebarNav from '../sidebar-nav'
import UserMenu from '../user-menu'

/**
 * The signed-in pages' document (the dashboard and the settings pages): the sidebar (brand, navigation), the top bar
 * (the phone's menu, the breadcrumb, the Light / Dark / System switch, the user menu), then the page. `title` is the
 * document's title and the breadcrumb. Live's default layout (config `live.layout`).
 */
export default function AppLayout({ title, children }: { title?: string; children?: Renderable }) {
  return (
    <html lang="en" class={appearanceClass()}>
      <Head title={title} />
      <body class="min-h-screen antialiased">
        <div class="shell">
          <aside class="sidebar">
            <Brand href={route('dashboard', undefined, false)} />
            <SidebarNav />
          </aside>
          <div class="shell-main">
            <header class="topbar">
              <details class="menu lg:hidden" data-menu="navigation">
                <summary class="btn btn-quiet btn-icon">
                  <Icon name="menu" />
                  <span class="sr-only">Menu</span>
                </summary>
                <div class="menu-panel menu-panel-start">
                  <SidebarNav />
                </div>
              </details>
              <nav aria-label="Breadcrumb" class="crumbs">
                <ol>
                  <li>
                    <a href={route('dashboard', undefined, false)} o:navigate>
                      {String(config('app.name', 'Oriel'))}
                    </a>
                  </li>
                  <li>{title}</li>
                </ol>
              </nav>
              <AppearanceSwitch icons />
              <UserMenu />
            </header>
            <main class="page">{children}</main>
          </div>
        </div>
      </body>
    </html>
  )
}
