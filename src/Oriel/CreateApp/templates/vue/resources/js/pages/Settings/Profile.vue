<script setup lang="ts">
import { Head, Link, route, useForm, usePage } from '@orieljs/inertia-vue'
import DeleteUser from '@/components/DeleteUser.vue'
import HeadingSmall from '@/components/HeadingSmall.vue'
import InputError from '@/components/InputError.vue'
import AppLayout from '@/layouts/AppLayout.vue'
import SettingsLayout from '@/layouts/SettingsLayout.vue'

const page = usePage<'Settings/Profile'>()
const user = page.props.auth.user!

const form = useForm({
  name: user.name,
  email: user.email,
})

const submit = () => {
  form.patch(route('profile.update'), {
    preserveScroll: true,
  })
}
</script>

<template>
  <AppLayout>
    <Head title="Profile settings" />

    <SettingsLayout>
      <section class="card grid gap-5">
        <HeadingSmall title="Profile information" description="Update your name and email address" />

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
              autocomplete="username"
              placeholder="Email address"
              required
              :aria-invalid="form.errors.email ? 'true' : undefined"
              :aria-describedby="form.errors.email ? 'email-error' : undefined"
            />
            <InputError id="email-error" :message="form.errors.email" />
          </div>

          <template v-if="page.props.mustVerifyEmail && page.props.auth.user?.email_verified_at === null">
            <p class="text-ash">Your email address is unverified. <Link :href="route('verification.send')" method="post" as="button" class="link">Click here to re-send the verification email.</Link></p>

            <p role="status" class="status">{{ page.props.status === 'verification-link-sent' ? 'A new verification link has been sent to your email address.' : '' }}</p>
          </template>

          <div class="flex items-center gap-5">
            <button type="submit" class="btn" :disabled="form.processing">Save</button>
            <p role="status" class="status">{{ form.recentlySuccessful ? 'Saved' : '' }}</p>
          </div>
        </form>
      </section>

      <DeleteUser />
    </SettingsLayout>
  </AppLayout>
</template>
