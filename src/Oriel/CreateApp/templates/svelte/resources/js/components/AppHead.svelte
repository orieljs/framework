<script lang="ts">
  // The document title: the page's title and the app's name (VITE_APP_NAME). Svelte has no Inertia Head component.
  let { title = '' }: { title?: string } = $props()

  const appName = import.meta.env.VITE_APP_NAME || 'Oriel'
  const fullTitle = $derived(title ? `${title} – ${appName}` : appName)
</script>

<svelte:head>
  <title>{fullTitle}</title>
</svelte:head>
