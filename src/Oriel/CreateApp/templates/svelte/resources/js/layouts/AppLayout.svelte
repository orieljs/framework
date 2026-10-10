<script lang="ts">
  import { isCurrentRoute, Link, page, route } from '@orieljs/inertia-svelte'
  import type { Snippet } from 'svelte'

  let { children }: { children: Snippet } = $props()
</script>

<header>
  <nav aria-label="Main" class="mx-auto flex w-full max-w-page items-center gap-5 px-5 py-5">
    <Link href={route('dashboard')} class="nav-link" aria-current={isCurrentRoute('dashboard') ? 'page' : undefined}>Dashboard</Link>
    <Link href={route('profile.edit')} class="nav-link" aria-current={isCurrentRoute('profile.edit', 'password.edit') ? 'true' : undefined}>
      Settings
    </Link>
    <span class="ml-auto text-dim">{page.props.auth.user?.name}</span>
    <Link href={route('logout')} method="post" as="button" class="btn btn-secondary">Log out</Link>
  </nav>
</header>
<main class="mx-auto w-full max-w-page px-5 py-20">
  {@render children()}
</main>
