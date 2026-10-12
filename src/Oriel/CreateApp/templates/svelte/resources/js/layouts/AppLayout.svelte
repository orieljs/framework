<script lang="ts">
  import { page, route } from '@orieljs/inertia-svelte'
  import type { Snippet } from 'svelte'
  import AppHead from '@/components/AppHead.svelte'
  import AppearanceSwitch from '@/components/AppearanceSwitch.svelte'
  import Brand from '@/components/Brand.svelte'
  import Icon from '@/components/Icon.svelte'
  import SidebarNav from '@/components/SidebarNav.svelte'
  import UserMenu from '@/components/UserMenu.svelte'

  // The signed-in pages' frame: the sidebar (brand, navigation), the top bar (the phone's menu, the breadcrumb, the
  // Light / Dark / System switch, the user menu), then the page. title is the document's title and the breadcrumb.
  let { title, children }: { title: string; children: Snippet } = $props()
</script>

<AppHead {title} />

<div class="shell">
  <aside class="sidebar">
    <Brand href={route('dashboard')} />
    <SidebarNav />
  </aside>
  <div class="shell-main">
    <header class="topbar">
      <details class="menu lg:hidden" data-menu="navigation">
        <summary class="btn btn-quiet btn-icon"><Icon name="menu" /><span class="sr-only">Menu</span></summary>
        <div class="menu-panel menu-panel-start">
          <SidebarNav />
        </div>
      </details>
      <nav aria-label="Breadcrumb" class="crumbs">
        <ol>
          <li><a href={route('dashboard')}>{page.props.name}</a></li>
          <li>{title}</li>
        </ol>
      </nav>
      <AppearanceSwitch icons />
      <UserMenu />
    </header>
    <main class="page">
      {@render children()}
    </main>
  </div>
</div>
