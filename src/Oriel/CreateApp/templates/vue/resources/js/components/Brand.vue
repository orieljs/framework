<script setup lang="ts">
// The mark and the app's name, linking to href (the welcome page, or the dashboard once signed in).
defineProps<{ href: string }>()
</script>

<template>
  <a class="brand" :href="href"><img src="/favicon.svg" alt="" width="24" height="26" />{{ $page.props.name }}</a>
</template>
