<script setup lang="ts">
defineProps<{ title: string; description: string }>()
</script>

<template>
  <div class="grid gap-2">
    <h2 class="text-subheading font-semibold">{{ title }}</h2>
    <p class="text-dim">{{ description }}</p>
  </div>
</template>
