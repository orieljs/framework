<script setup lang="ts">
import { Head, Link, route, useForm } from '@orieljs/inertia-vue'
import InputError from '../../components/InputError.vue'
import AuthLayout from '../../layouts/AuthLayout.vue'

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

    <form class="card grid gap-5" @submit.prevent="submit">
      <div class="field">
        <label class="label" for="name">Name</label>
        <input id="name" v-model="form.name" class="input" name="name" type="text" autocomplete="name" placeholder="Full name" required autofocus />
        <InputError :message="form.errors.name" />
      </div>

      <div class="field">
        <label class="label" for="email">Email address</label>
        <input id="email" v-model="form.email" class="input" name="email" type="email" autocomplete="email" placeholder="email@example.com" required />
        <InputError :message="form.errors.email" />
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
        />
        <InputError :message="form.errors.password" />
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
        />
        <InputError :message="form.errors.password_confirmation" />
      </div>

      <button type="submit" class="btn w-full" :disabled="form.processing">Create account</button>

      <p class="text-center text-dim">Already have an account? <Link class="link" :href="route('login')">Log in</Link></p>
    </form>
  </AuthLayout>
</template>
