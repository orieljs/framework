<script setup lang="ts">
import { Head } from '@orieljs/inertia-vue'
import AppLayout from '../layouts/AppLayout.vue'
</script>

<template>
  <AppLayout>
    <Head title="Dashboard" />

    <div class="grid gap-8">
      <h1 class="text-heading font-semibold">Dashboard</h1>
      <section class="card">
        <p class="text-ash">You're logged in!</p>
      </section>
    </div>
  </AppLayout>
</template>
