<script setup lang="ts">
import { Head, route } from '@orieljs/inertia-vue'
import AppearanceSwitch from '@/components/AppearanceSwitch.vue'
import Brand from '@/components/Brand.vue'
import Icon from '@/components/Icon.vue'
import SidebarNav from '@/components/SidebarNav.vue'
import UserMenu from '@/components/UserMenu.vue'

// The signed-in pages' frame: the sidebar (brand, navigation), the top bar (the phone's menu, the breadcrumb, the
// Light / Dark / System switch, the user menu), then the page. title is the document's title and the breadcrumb.
defineProps<{ title: string }>()
</script>

<template>
  <div class="shell">
    <Head :title="title" />
    <aside class="sidebar">
      <Brand :href="route('dashboard')" />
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
              <a :href="route('dashboard')">{{ $page.props.name }}</a>
            </li>
            <li>{{ title }}</li>
          </ol>
        </nav>
        <AppearanceSwitch icons />
        <UserMenu />
      </header>
      <main class="page">
        <slot />
      </main>
    </div>
  </div>
</template>
