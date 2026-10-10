<script setup lang="ts">
// The id is what the input's aria-describedby names while the message shows.
defineProps<{ id?: string; message?: string }>()
</script>

<template>
  <p v-if="message" :id="id" class="error">{{ message }}</p>
</template>
