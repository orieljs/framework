<script setup lang="ts">
import { isCurrentRoute, Link, route } from '@orieljs/inertia-vue'
import Brand from '@/components/Brand.vue'

// The guest pages: the sky, the brand with Log in and Register (except the page's own), then the glass card with the
// page's heading and description, the status region and the form. status: the page's message ("A reset link will be
// sent ..."), in a region that is always there, so it is announced when an update brings it.
defineProps<{ title: string; description: string; status?: string }>()
</script>

<template>
  <div class="sky">
    <header class="sky-header">
      <Brand href="/" />
      <nav v-if="$page.props.auth.user === null" aria-label="Guest" class="flex items-center gap-2.5">
        <Link v-if="!isCurrentRoute('login')" class="btn btn-ghost" :href="route('login')">Log in</Link>
        <Link v-if="!isCurrentRoute('register')" class="btn btn-sm" :href="route('register')">Register</Link>
      </nav>
    </header>
    <main class="mx-auto grid w-full max-w-[460px] flex-1 content-center px-5 pt-4 pb-16">
      <div class="glass grid gap-8">
        <div class="grid gap-2">
          <h1 class="text-heading font-semibold">{{ title }}</h1>
          <p class="description">{{ description }}</p>
        </div>
        <p role="status" class="status">{{ status }}</p>
        <slot />
      </div>
    </main>
  </div>
</template>
