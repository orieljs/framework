<script lang="ts">
  // The id is what the input's aria-describedby names while the message shows.
  let { id, message }: { id?: string; message?: string } = $props()
</script>

{#if message}
  <p class="error" {id}>{message}</p>
{/if}
