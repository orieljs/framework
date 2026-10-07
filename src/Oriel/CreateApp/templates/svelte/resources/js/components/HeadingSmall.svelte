<script lang="ts">
  let { title, description }: { title: string; description: string } = $props()
</script>

<div class="grid gap-2">
  <h2 class="text-subheading font-semibold">{title}</h2>
  <p class="text-dim">{description}</p>
</div>
