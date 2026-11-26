<script lang="ts">
  import { isCurrentRoute, route } from '@orieljs/inertia-svelte'
  import type { Snippet } from 'svelte'
  import NavLink from '@/components/NavLink.svelte'

  // The settings pages, inside AppLayout: the heading, the Profile, Password, Two-factor and Appearance tabs, then the sections.
  let { children }: { children: Snippet } = $props()
</script>

<div class="grid gap-1">
  <h1 class="title">Settings</h1>
  <p class="description">Manage your profile and account settings</p>
</div>
<nav aria-label="Settings" class="seg">
  <NavLink href={route('profile.edit')} current={isCurrentRoute('profile.edit') && 'page'}>Profile</NavLink>
  <NavLink href={route('password.edit')} current={isCurrentRoute('password.edit') && 'page'}>Password</NavLink>
  <NavLink href={route('two-factor.show')} current={isCurrentRoute('two-factor.show') && 'page'}>Two-factor</NavLink>
  <NavLink href={route('appearance.edit')} current={isCurrentRoute('appearance.edit') && 'page'}>Appearance</NavLink>
</nav>
{@render children()}
