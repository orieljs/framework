<script setup lang="ts">
import { Head, route, useForm, usePage } from '@orieljs/inertia-vue'
import InputError from '@/components/InputError.vue'
import AuthLayout from '@/layouts/AuthLayout.vue'

const page = usePage<'Auth/ResetPassword'>()

const form = useForm({
  token: page.props.token,
  email: page.props.email,
  password: '',
  password_confirmation: '',
})

const submit = () => {
  form.post(route('password.store'), {
    onFinish: () => form.reset('password', 'password_confirmation'),
  })
}
</script>

<template>
  <AuthLayout title="Reset password" description="Please enter your new password below">
    <Head title="Reset password" />

    <form class="card grid gap-5" @submit.prevent="submit">
      <div class="field">
        <label class="label" for="email">Email</label>
        <input
          id="email"
          v-model="form.email"
          class="input"
          name="email"
          type="email"
          autocomplete="email"
          readonly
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
          autofocus
          v-focus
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
          :aria-invalid="form.errors.password_confirmation ? 'true' : undefined"
          :aria-describedby="form.errors.password_confirmation ? 'password_confirmation-error' : undefined"
        />
        <InputError id="password_confirmation-error" :message="form.errors.password_confirmation" />
      </div>

      <button type="submit" class="btn w-full" :disabled="form.processing">Reset password</button>
    </form>
  </AuthLayout>
</template>
