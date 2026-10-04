<script setup lang="ts">
import { Link, route } from '@orieljs/inertia-vue'
import { onMounted, ref } from 'vue'
import Layout from './Layout.vue'
import { mounts } from './mounts'
defineOptions({ layout: Layout })
defineProps<{ counter: number }>()
const url = route as unknown as (name: string) => string
const clicks = ref(0)
onMounted(() => {
  mounts.home++
})
</script>

<template>
  <main data-page="Conformance/Home">
    <span data-testid="counter">{{ counter }}</span>
    <button data-testid="page-clicks" @click="clicks++">{{ clicks }}</button>
    <Link data-testid="reload-counter" :href="url('home')" :only="['counter']" preserve-state>Reload</Link>
    <Link data-testid="visit-home" :href="url('home')">Home again</Link>
    <Link data-testid="link-other" :href="url('other')">Other</Link>
  </main>
</template>
