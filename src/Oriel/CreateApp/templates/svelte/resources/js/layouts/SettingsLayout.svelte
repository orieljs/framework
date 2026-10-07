<script lang="ts">
  import { isCurrentRoute, Link, route } from '@orieljs/inertia-svelte'
  import type { Snippet } from 'svelte'

  let { children }: { children: Snippet } = $props()
</script>

<div class="grid gap-8">
  <div class="grid gap-2">
    <h1 class="text-heading font-semibold">Settings</h1>
    <p class="text-dim">Manage your profile and account settings</p>
  </div>
  <nav aria-label="Settings" class="flex gap-5">
    <Link href={route('profile.edit')} class="nav-link" aria-current={isCurrentRoute('profile.edit') ? 'page' : undefined}>Profile</Link>
    <Link href={route('password.edit')} class="nav-link" aria-current={isCurrentRoute('password.edit') ? 'page' : undefined}>Password</Link>
  </nav>
  <div class="grid gap-8">
    {@render children()}
  </div>
</div>
