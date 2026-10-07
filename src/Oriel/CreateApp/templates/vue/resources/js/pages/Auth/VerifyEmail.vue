<script setup lang="ts">
import { Head, Link, route, useForm, usePage } from '@orieljs/inertia-vue'
import AuthLayout from '../../layouts/AuthLayout.vue'

const page = usePage<'Auth/VerifyEmail'>()

const form = useForm({})

const submit = () => {
  form.post(route('verification.send'))
}
</script>

<template>
  <AuthLayout title="Verify email" description="Please verify your email address by clicking on the link we just emailed to you.">
    <Head title="Email verification" />

    <p v-if="page.props.status === 'verification-link-sent'" role="status" class="status">A new verification link has been sent to the email address you provided during registration.</p>

    <form class="card grid gap-5" @submit.prevent="submit">
      <button type="submit" class="btn w-full" :disabled="form.processing">Resend verification email</button>
    </form>

    <Link :href="route('logout')" method="post" as="button" class="btn btn-secondary mx-auto">Log out</Link>
  </AuthLayout>
</template>
