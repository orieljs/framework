<script lang="ts">
  import { Link, page, route } from '@orieljs/inertia-svelte'

  let { counter, stable, auth }: { counter: number; stable: string; auth: { user: { name: string } } } = $props()
</script>

<main data-page="Conformance/Home">
  <span data-testid="counter">{counter}</span>
  <span data-testid="stable">{stable}</span>
  <span data-testid="user">{auth.user.name}</span>
  <span data-testid="flash">{page.flash.saved ?? ''}</span>
  <Link data-testid="link-other" href={route('other')}>Other</Link>
  <Link data-testid="reload-counter" href={route('home')} only={['counter']} preserveState>Reload</Link>
  <Link data-testid="link-deferred" href={route('deferred')}>Deferred</Link>
  <Link data-testid="put-item" href={route('items.update', { item: 1 })} method="put" as="button">Update</Link>
</main>
