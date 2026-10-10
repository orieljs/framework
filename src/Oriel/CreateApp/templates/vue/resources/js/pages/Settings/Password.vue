<script setup lang="ts">
import { Head, route, useForm } from '@orieljs/inertia-vue'
import { ref } from 'vue'
import HeadingSmall from '@/components/HeadingSmall.vue'
import InputError from '@/components/InputError.vue'
import AppLayout from '@/layouts/AppLayout.vue'
import SettingsLayout from '@/layouts/SettingsLayout.vue'

const passwordInput = ref<HTMLInputElement | null>(null)
const currentPasswordInput = ref<HTMLInputElement | null>(null)

const form = useForm({
  current_password: '',
  password: '',
  password_confirmation: '',
})

const updatePassword = () => {
  form.put(route('password.update'), {
    preserveScroll: true,
    onSuccess: () => form.reset(),
    onError: (errors) => {
      if (errors.password) {
        form.reset('password', 'password_confirmation')
        passwordInput.value?.focus()
      }

      if (errors.current_password) {
        form.reset('current_password')
        currentPasswordInput.value?.focus()
      }
    },
  })
}
</script>

<template>
  <AppLayout>
    <Head title="Password settings" />

    <SettingsLayout>
      <section class="card grid gap-5">
        <HeadingSmall title="Update password" description="Ensure your account is using a long, random password to stay secure" />

        <form class="grid gap-5" @submit.prevent="updatePassword">
          <div class="field">
            <label class="label" for="current_password">Current password</label>
            <input
              id="current_password"
              ref="currentPasswordInput"
              v-model="form.current_password"
              class="input"
              name="current_password"
              type="password"
              autocomplete="current-password"
              placeholder="Current password"
              :aria-invalid="form.errors.current_password ? 'true' : undefined"
              :aria-describedby="form.errors.current_password ? 'current_password-error' : undefined"
            />
            <InputError id="current_password-error" :message="form.errors.current_password" />
          </div>

          <div class="field">
            <label class="label" for="password">New password</label>
            <input
              id="password"
              ref="passwordInput"
              v-model="form.password"
              class="input"
              name="password"
              type="password"
              autocomplete="new-password"
              placeholder="New password"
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

          <div class="flex items-center gap-5">
            <button type="submit" class="btn" :disabled="form.processing">Save password</button>
            <p role="status" class="status">{{ form.recentlySuccessful ? 'Saved' : '' }}</p>
          </div>
        </form>
      </section>
    </SettingsLayout>
  </AppLayout>
</template>
