<script setup lang="ts">
import { Head, Link, route, useForm, usePage } from '@orieljs/inertia-vue'
import InputError from '@/components/InputError.vue'
import AuthLayout from '@/layouts/AuthLayout.vue'

const page = usePage<'Auth/Login'>()

const form = useForm({
  email: '',
  password: '',
  remember: false,
})

const submit = () => {
  form.post(route('login'), {
    onFinish: () => form.reset('password'),
  })
}
</script>

<template>
  <AuthLayout title="Log in to your account" description="Enter your email and password below to log in" :status="page.props.status">
    <Head title="Log in" />

    <form class="grid gap-5" @submit.prevent="submit">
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
          autofocus
          v-focus
          :aria-invalid="form.errors.email ? 'true' : undefined"
          :aria-describedby="form.errors.email ? 'email-error' : undefined"
        />
        <InputError id="email-error" :message="form.errors.email" />
      </div>

      <div class="field">
        <div class="flex items-center">
          <label class="label" for="password">Password</label>
          <Link v-if="page.props.canResetPassword" class="link ml-auto" :href="route('password.request')">Forgot password?</Link>
        </div>
        <input
          id="password"
          v-model="form.password"
          class="input"
          name="password"
          type="password"
          autocomplete="current-password"
          placeholder="Password"
          required
          :aria-invalid="form.errors.password ? 'true' : undefined"
          :aria-describedby="form.errors.password ? 'password-error' : undefined"
        />
        <InputError id="password-error" :message="form.errors.password" />
      </div>

      <div class="flex items-center gap-2.5">
        <input id="remember" v-model="form.remember" name="remember" type="checkbox" class="checkbox" />
        <label class="text-sm text-body" for="remember">Remember me</label>
      </div>

      <button type="submit" class="btn w-full" :disabled="form.processing">Log in</button>

      <p class="text-center text-sm text-muted">New here? <Link class="link" :href="route('register')">Create an account</Link></p>
    </form>
  </AuthLayout>
</template>
