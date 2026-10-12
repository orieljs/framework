<script setup lang="ts">
import { Link } from '@orieljs/inertia-vue'

// A sidebar link (.nav-link) or a settings tab (in .seg): an Inertia visit, marked while it is current. current is
// its aria-current: "page" on the link to the current page, "true" on the link to its section (raised either way).
defineProps<{ href: string; current: 'page' | 'true' | false }>()
</script>

<template>
  <Link :href="href" :aria-current="current || undefined"><slot /></Link>
</template>
