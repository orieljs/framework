<script lang="ts">
  import type { Snippet } from 'svelte'

  // status: the page's message ("A reset link will be sent ..."), in a region that is always there, so it is announced
  // when an update brings it.
  let { title, description, status, children }: { title: string; description: string; status?: string; children: Snippet } = $props()
</script>

<main class="mx-auto grid w-full max-w-md gap-8 px-5 py-20">
  <div class="grid gap-2">
    <h1 class="text-heading font-semibold">{title}</h1>
    <p class="text-dim">{description}</p>
  </div>
  <p role="status" class="status">{status ?? ''}</p>
  {@render children()}
</main>
