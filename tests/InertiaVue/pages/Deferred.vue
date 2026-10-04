<script setup lang="ts">
defineProps<{ slow?: string }>()
</script>

<template>
  <main data-page="Conformance/Deferred"><span data-testid="slow">{{ slow ?? 'loading' }}</span></main>
</template>
