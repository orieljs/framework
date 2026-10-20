<script setup lang="ts">
import { Link } from '@orieljs/inertia-vue'

// A sidebar link or a settings tab: an Inertia visit, marked while it is current. current is its aria-current: "page"
// on the link to the current page, "true" on the link to its section (raised either way). It adds no class of its
// own: a sidebar link passes class="nav-link"; a settings tab takes none (the .seg track styles its links).
defineProps<{ href: string; current: 'page' | 'true' | false }>()
</script>

<template>
  <Link :href="href" :aria-current="current || undefined"><slot /></Link>
</template>
