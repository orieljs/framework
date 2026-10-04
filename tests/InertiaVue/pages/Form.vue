<script setup lang="ts">
import { route, useForm } from '@orieljs/inertia-vue'
const url = route as unknown as (name: string) => string
const form = useForm({ title: '' })
</script>

<template>
  <main data-page="Conformance/Form">
    <input v-model="form.title" name="title" />
    <span data-testid="error-title">{{ form.errors.title ?? '' }}</span>
    <span data-testid="processing">{{ form.processing ? 'busy' : 'idle' }}</span>
    <button data-testid="submit" @click="form.post(url('form.store'))">Save</button>
  </main>
</template>
