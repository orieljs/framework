import { Head, route, usePage } from '@orieljs/inertia-solid'
import { createContext, createRenderEffect, createSignal, useContext, type JSX } from 'solid-js'
import AppearanceSwitch from '@/components/AppearanceSwitch'
import Brand from '@/components/Brand'
import Icon from '@/components/Icon'
import SidebarNav from '@/components/SidebarNav'
import UserMenu from '@/components/UserMenu'

const TitleContext = createContext<(title: string) => void>()

/** A signed-in page's title: the document's title and the breadcrumb's last step (`<PageTitle title="Dashboard" />`). */
export function PageTitle(props: { title: string }) {
  const setTitle = useContext(TitleContext)
  createRenderEffect(() => setTitle?.(props.title))

  return <Head title={props.title} />
}

/**
 * The signed-in pages' frame: the sidebar (brand, navigation), the top bar (the phone's menu, the breadcrumb, the
 * Light / Dark / System switch, the user menu), then the page. A persistent layout (`Page.layout = AppLayout`): it
 * stays mounted while the user moves between the pages that use it, and each page names itself with PageTitle.
 */
export default function AppLayout(props: { children?: JSX.Element }) {
  const page = usePage()
  const [title, setTitle] = createSignal('')
  // The page renders first, so its title is set before the breadcrumb reads it (on the server too).
  const content = <TitleContext.Provider value={setTitle}>{props.children}</TitleContext.Provider>

  return (
    <div class="shell">
      <aside class="sidebar">
        <Brand href={route('dashboard')} />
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
                <a href={route('dashboard')}>{page.props.name}</a>
              </li>
              <li>{title()}</li>
            </ol>
          </nav>
          <AppearanceSwitch icons />
          <UserMenu />
        </header>
        <main class="page">{content}</main>
      </div>
    </div>
  )
}
