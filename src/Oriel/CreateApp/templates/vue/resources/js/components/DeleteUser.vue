<script setup lang="ts">
import { route, useForm } from '@orieljs/inertia-vue'
import { ref } from 'vue'
import HeadingSmall from './HeadingSmall.vue'
import InputError from './InputError.vue'

const passwordInput = ref<HTMLInputElement | null>(null)

const form = useForm({
  password: '',
})

const deleteUser = () => {
  form.delete(route('profile.destroy'), {
    preserveScroll: true,
    onError: () => passwordInput.value?.focus(),
    onFinish: () => form.reset(),
  })
}
</script>

<template>
  <section class="card grid gap-5">
    <HeadingSmall title="Delete account" description="Delete your account and all of its resources" />

    <form class="grid gap-5" @submit.prevent="deleteUser">
      <p class="text-ash">Please proceed with caution, this cannot be undone.</p>

      <div class="field">
        <label class="label" for="password">Password</label>
        <input
          id="password"
          ref="passwordInput"
          v-model="form.password"
          class="input"
          name="password"
          type="password"
          autocomplete="current-password"
          placeholder="Password"
        />
        <InputError :message="form.errors.password" />
      </div>

      <button type="submit" class="btn btn-danger" :disabled="form.processing">Delete account</button>
    </form>
  </section>
</template>
