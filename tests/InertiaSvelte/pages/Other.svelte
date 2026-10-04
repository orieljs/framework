<script lang="ts">
  import { Link, route } from '@orieljs/inertia-svelte'

  let { title, auth }: { title: string; auth: { user: { name: string } } } = $props()
</script>

<svelte:head>
  <title>{title}</title>
</svelte:head>

<main data-page="Conformance/Other">
  <span data-testid="title">{title}</span>
  <span data-testid="user">{auth.user.name}</span>
  <Link data-testid="link-home" href={route('home')}>Home</Link>
</main>
