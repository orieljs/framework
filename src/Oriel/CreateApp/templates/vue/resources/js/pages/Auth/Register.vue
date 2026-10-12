<script setup lang="ts">
import { Head, Link, route, useForm } from '@orieljs/inertia-vue'
import InputError from '@/components/InputError.vue'
import AuthLayout from '@/layouts/AuthLayout.vue'

const form = useForm({
  name: '',
  email: '',
  password: '',
  password_confirmation: '',
})

const submit = () => {
  form.post(route('register'), {
    onFinish: () => form.reset('password', 'password_confirmation'),
  })
}
</script>

<template>
  <AuthLayout title="Create an account" description="Enter your details below to create your account">
    <Head title="Register" />

    <form class="grid gap-5" @submit.prevent="submit">
      <div class="field">
        <label class="label" for="name">Name</label>
        <input
          id="name"
          v-model="form.name"
          class="input"
          name="name"
          type="text"
          autocomplete="name"
          placeholder="Full name"
          required
          :disabled="form.processing"
          autofocus
          v-focus
          :aria-invalid="form.errors.name ? 'true' : undefined"
          :aria-describedby="form.errors.name ? 'name-error' : undefined"
        />
        <InputError id="name-error" :message="form.errors.name" />
      </div>

      <div class="field">
        <label class="label" for="email">Email address</label>
        <input
          id="email"
          v-model="form.email"
          class="input"
          name="email"
          type="email"
          autocomplete="email"
          placeholder="email@example.com"
          required
          :disabled="form.processing"
          :aria-invalid="form.errors.email ? 'true' : undefined"
          :aria-describedby="form.errors.email ? 'email-error' : undefined"
        />
        <InputError id="email-error" :message="form.errors.email" />
      </div>

      <div class="field">
        <label class="label" for="password">Password</label>
        <input
          id="password"
          v-model="form.password"
          class="input"
          name="password"
          type="password"
          autocomplete="new-password"
          placeholder="Password"
          required
          :disabled="form.processing"
          :aria-invalid="form.errors.password ? 'true' : undefined"
          :aria-describedby="form.errors.password ? 'password-error' : undefined"
        />
        <InputError id="password-error" :message="form.errors.password" />
      </div>

      <div class="field">
        <label class="label" for="password_confirmation">Confirm password</label>
        <input
          id="password_confirmation"
          v-model="form.password_confirmation"
          class="input"
          name="password_confirmation"
          type="password"
          autocomplete="new-password"
          placeholder="Confirm password"
          required
          :disabled="form.processing"
          :aria-invalid="form.errors.password_confirmation ? 'true' : undefined"
          :aria-describedby="form.errors.password_confirmation ? 'password_confirmation-error' : undefined"
        />
        <InputError id="password_confirmation-error" :message="form.errors.password_confirmation" />
      </div>

      <button type="submit" class="btn w-full" :disabled="form.processing">Create account</button>

      <p class="text-center text-sm text-muted">Already registered? <Link class="link" :href="route('login')">Log in</Link></p>
    </form>
  </AuthLayout>
</template>
