<script lang="ts">
  import { Link } from '@orieljs/inertia-svelte'
  import type { ComponentProps } from 'svelte'

  // A sidebar link (.nav-link) or a settings tab (in .seg): an Inertia visit, marked while it is current. current is
  // its aria-current: "page" on the link to the current page, "true" on the link to its section (raised either way).
  let { current, children, ...props }: ComponentProps<typeof Link> & { current: 'page' | 'true' | false } = $props()
</script>

<Link aria-current={current || undefined} {...props}>{@render children?.()}</Link>
