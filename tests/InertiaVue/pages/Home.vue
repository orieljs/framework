<script setup lang="ts">
import { Link, route, usePage } from '@orieljs/inertia-vue'
// The conformance routes are registered at run time (defineRoutes), so they are not in RouteList.
const url = route as unknown as (name: string, parameters?: Record<string, unknown>) => string
defineProps<{ counter: number; stable: string; auth: { user: { name: string } } }>()
const page = usePage()
</script>

<template>
  <main data-page="Conformance/Home">
    <span data-testid="counter">{{ counter }}</span>
    <span data-testid="stable">{{ stable }}</span>
    <span data-testid="user">{{ auth.user.name }}</span>
    <span data-testid="flash">{{ page.flash.saved ?? '' }}</span>
    <Link data-testid="link-other" :href="url('other')">Other</Link>
    <Link data-testid="reload-counter" :href="url('home')" :only="['counter']" preserve-state>Reload</Link>
    <Link data-testid="link-deferred" :href="url('deferred')">Deferred</Link>
    <Link data-testid="put-item" :href="url('items.update', { item: 1 })" method="put" as="button">Update</Link>
  </main>
</template>
