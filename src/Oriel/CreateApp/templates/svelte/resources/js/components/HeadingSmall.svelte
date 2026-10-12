<script lang="ts">
  // A settings section's heading and description, beside its form.
  let { title, description }: { title: string; description: string } = $props()
</script>

<div class="grid content-start gap-1">
  <h2 class="section-title">{title}</h2>
  <p class="description">{description}</p>
</div>
