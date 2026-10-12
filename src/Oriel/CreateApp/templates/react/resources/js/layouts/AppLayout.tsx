import { Head, route, usePage } from '@orieljs/inertia-react'
import type { ReactNode } from 'react'
import AppearanceSwitch from '@/components/AppearanceSwitch'
import Brand from '@/components/Brand'
import Icon from '@/components/Icon'
import SidebarNav from '@/components/SidebarNav'
import UserMenu from '@/components/UserMenu'

/**
 * The signed-in pages' frame: the sidebar (brand, navigation), the top bar (the phone's menu, the breadcrumb, the
 * Light / Dark / System switch, the user menu), then the page. `title` is the document's title and the breadcrumb.
 */
export default function AppLayout({ title, children }: { title: string; children: ReactNode }) {
  const { name } = usePage().props

  return (
    <div className="shell">
      <Head title={title} />
      <aside className="sidebar">
        <Brand href={route('dashboard')} />
        <SidebarNav />
      </aside>
      <div className="shell-main">
        <header className="topbar">
          <details className="menu lg:hidden" data-menu="navigation">
            <summary className="btn btn-quiet btn-icon">
              <Icon name="menu" />
              <span className="sr-only">Menu</span>
            </summary>
            <div className="menu-panel menu-panel-start">
              <SidebarNav />
            </div>
          </details>
          <nav aria-label="Breadcrumb" className="crumbs">
            <ol>
              <li>
                <a href={route('dashboard')}>{name}</a>
              </li>
              <li>{title}</li>
            </ol>
          </nav>
          <AppearanceSwitch icons />
          <UserMenu />
        </header>
        <main className="page">{children}</main>
      </div>
    </div>
  )
}
