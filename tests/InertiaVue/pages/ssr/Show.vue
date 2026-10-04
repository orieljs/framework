<script setup lang="ts">
import { Head, Link, usePage } from '@orieljs/inertia-vue'
import { ref } from 'vue'
defineProps<{ post: { title: string } }>()
const page = usePage()
const likes = ref(0)
</script>

<template>
  <Head :title="post.title">
    <meta name="description" content="A post" />
  </Head>
  <article data-page="Posts/Show">
    <h1 data-testid="title">{{ post.title }}</h1>
    <span data-testid="url">{{ page.url }}</span>
    <button data-testid="likes" @click="likes++">{{ likes }}</button>
    <Link data-testid="back" href="/posts">Back</Link>
  </article>
</template>
