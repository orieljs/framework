<script setup lang="ts">
import { route, useForm } from '@orieljs/inertia-vue'
import { ref } from 'vue'
import HeadingSmall from '@/components/HeadingSmall.vue'
import InputError from '@/components/InputError.vue'

// The profile page's last section: deleting the account, confirmed with the current password.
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
  <section class="card card-danger section">
    <HeadingSmall title="Delete account" description="Delete your account and all of its resources" />

    <form class="form" @submit.prevent="deleteUser">
      <p class="text-sm text-body">Please proceed with caution, this cannot be undone.</p>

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
          :aria-invalid="form.errors.password ? 'true' : undefined"
          :aria-describedby="form.errors.password ? 'password-error' : undefined"
        />
        <InputError id="password-error" :message="form.errors.password" />
      </div>

      <div>
        <button type="submit" class="btn btn-danger" :disabled="form.processing">Delete account</button>
      </div>
    </form>
  </section>
</template>
