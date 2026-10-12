<script setup lang="ts">
// A settings section's heading and description.
defineProps<{ title: string; description: string }>()
</script>

<template>
  <div class="grid content-start gap-1">
    <h2 class="section-title">{{ title }}</h2>
    <p class="description">{{ description }}</p>
  </div>
</template>
