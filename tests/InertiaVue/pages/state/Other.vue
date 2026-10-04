<script setup lang="ts">
import { Link, route } from '@orieljs/inertia-vue'
import Layout from './Layout.vue'
defineOptions({ layout: Layout })
defineProps<{ title: string }>()
const url = route as unknown as (name: string) => string
</script>

<template>
  <main data-page="Conformance/Other">
    <span data-testid="title">{{ title }}</span>
    <Link data-testid="link-home" :href="url('home')">Home</Link>
  </main>
</template>
