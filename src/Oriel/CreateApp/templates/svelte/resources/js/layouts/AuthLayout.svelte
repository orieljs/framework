<script lang="ts">
  import type { Snippet } from 'svelte'

  let { title, description, children }: { title: string; description: string; children: Snippet } = $props()
</script>

<main class="mx-auto grid w-full max-w-md gap-8 px-5 py-20">
  <div class="grid gap-2">
    <h1 class="text-heading font-semibold">{title}</h1>
    <p class="text-dim">{description}</p>
  </div>
  {@render children()}
</main>
