<script lang="ts">
  import { route, useForm } from '@orieljs/inertia-svelte'

  const form = useForm({ title: '' })
</script>

<main data-page="Conformance/Form">
  <input name="title" bind:value={form.title} />
  <span data-testid="error-title">{form.errors.title ?? ''}</span>
  <span data-testid="processing">{form.processing ? 'busy' : 'idle'}</span>
  <button data-testid="submit" onclick={() => form.post(route('form.store'))}>Save</button>
</main>
