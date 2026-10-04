<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { mounts } from './mounts'
const clicks = ref(0)
onMounted(() => {
  mounts.layout++
})
</script>

<template>
  <div data-testid="layout">
    <button data-testid="layout-clicks" @click="clicks++">{{ clicks }}</button>
    <slot />
  </div>
</template>
