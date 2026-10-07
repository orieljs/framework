<script setup lang="ts">
defineProps<{ title: string; description: string }>()
</script>

<template>
  <main class="mx-auto grid w-full max-w-md gap-8 px-5 py-20">
    <div class="grid gap-2">
      <h1 class="text-heading font-semibold">{{ title }}</h1>
      <p class="text-dim">{{ description }}</p>
    </div>
    <slot />
  </main>
</template>
