<script setup lang="ts">
// The mark and the app's name, as a link to href.
defineProps<{ href: string }>()
</script>

<template>
  <a class="brand" :href="href"><img src="/favicon.svg" alt="" width="24" height="26" />{{ $page.props.name }}</a>
</template>
