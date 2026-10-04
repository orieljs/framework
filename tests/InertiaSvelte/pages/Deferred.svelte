<script lang="ts">
  let { slow }: { slow?: string } = $props()
</script>

<main data-page="Conformance/Deferred"><span data-testid="slow">{slow ?? 'loading'}</span></main>
