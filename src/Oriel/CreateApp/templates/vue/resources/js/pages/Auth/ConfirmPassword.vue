<script setup lang="ts">
import { Head, route, useForm } from '@orieljs/inertia-vue'
import InputError from '@/components/InputError.vue'
import AuthLayout from '@/layouts/AuthLayout.vue'

const form = useForm({ password: '' })

const submit = () => {
  form.post(route('password.confirm.store'), {
    onFinish: () => form.reset('password'),
  })
}
</script>

<template>
  <AuthLayout title="Confirm your password" description="This is a secure area of the application. Please confirm your password before continuing.">
    <Head title="Confirm password" />

    <form class="grid gap-5" @submit.prevent="submit">
      <div class="field">
        <label class="label" for="password">Password</label>
        <input
          id="password"
          v-model="form.password"
          class="input"
          name="password"
          type="password"
          autocomplete="current-password"
          placeholder="Password"
          required
          autofocus
          v-focus
          :aria-invalid="form.errors.password ? 'true' : undefined"
          :aria-describedby="form.errors.password ? 'password-error' : undefined"
        />
        <InputError id="password-error" :message="form.errors.password" />
      </div>

      <button type="submit" class="btn w-full" :disabled="form.processing">Confirm password</button>
    </form>
  </AuthLayout>
</template>
