<script setup lang="ts">
import { Head, Link, route, useForm, usePage } from '@orieljs/inertia-vue'
import InputError from '../../components/InputError.vue'
import AuthLayout from '../../layouts/AuthLayout.vue'

const page = usePage<'Auth/ForgotPassword'>()

const form = useForm({
  email: '',
})

const submit = () => {
  form.post(route('password.email'))
}
</script>

<template>
  <AuthLayout title="Forgot password" description="Enter your email to receive a password reset link">
    <Head title="Forgot password" />

    <p v-if="page.props.status" role="status" class="status">{{ page.props.status }}</p>

    <form class="card grid gap-5" @submit.prevent="submit">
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
          autofocus
        />
        <InputError :message="form.errors.email" />
      </div>

      <button type="submit" class="btn w-full" :disabled="form.processing">Email password reset link</button>

      <p class="text-center text-dim">Or, return to <Link class="link" :href="route('login')">log in</Link></p>
    </form>
  </AuthLayout>
</template>
