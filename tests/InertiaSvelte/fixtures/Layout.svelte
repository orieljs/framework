<script lang="ts">
  import type { Snippet } from 'svelte'

  let { children }: { children: Snippet } = $props()
  let clicks = $state(0)
</script>

<div data-testid="layout">
  <button data-testid="layout-clicks" onclick={() => clicks++}>{clicks}</button>
  {@render children()}
</div>
