<script setup lang="ts">
import { Link, route } from '@orieljs/inertia-vue'
const url = route as unknown as (name: string) => string
defineProps<{ title: string; auth: { user: { name: string } } }>()
</script>

<template>
  <main data-page="Conformance/Other">
    <span data-testid="title">{{ title }}</span>
    <span data-testid="user">{{ auth.user.name }}</span>
    <Link data-testid="link-home" :href="url('home')">Home</Link>
  </main>
</template>
