<script lang="ts">
  import { isCurrentRoute, route } from '@orieljs/inertia-svelte'
  import Icon from '@/components/Icon.svelte'
  import NavLink from '@/components/NavLink.svelte'

  // The app's navigation, in the sidebar and in the phone's menu: Dashboard and Settings, then the Oriel links.
</script>

<nav aria-label="Main" class="side-nav">
  <NavLink class="nav-link" href={route('dashboard')} current={isCurrentRoute('dashboard') && 'page'}><Icon name="dashboard" />Dashboard</NavLink>
  <NavLink class="nav-link" href={route('profile.edit')} current={isCurrentRoute('profile.edit', 'password.edit', 'appearance.edit') && 'true'}>
    <Icon name="settings" />Settings
  </NavLink>
</nav>
<nav aria-label="Resources" class="side-nav-end">
  <a class="nav-link" href="https://github.com/orieljs/framework#readme"><Icon name="docs" />Documentation</a>
  <a class="nav-link" href="https://github.com/orieljs/framework"><Icon name="repository" />Repository</a>
</nav>
