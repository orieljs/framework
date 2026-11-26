<script setup lang="ts">
import { Head, route, useForm, usePage } from '@orieljs/inertia-vue'
import { ref } from 'vue'
import InputError from '@/components/InputError.vue'
import AuthLayout from '@/layouts/AuthLayout.vue'

const page = usePage<'Auth/TwoFactorChallenge'>()

// A wrong recovery code comes back to the recovery code field.
const recovery = ref(page.props.errors.recovery_code !== undefined)

const form = useForm({ code: '', recovery_code: '' })

const submit = () => {
  form.post(route('two-factor.login.store'), {
    onFinish: () => form.reset(),
  })
}

const toggle = () => {
  recovery.value = !recovery.value
  form.clearErrors()
  form.reset()
}
</script>

<template>
  <AuthLayout
    :title="recovery ? 'Recovery code' : 'Authentication code'"
    :description="
      recovery
        ? 'Please confirm access to your account by entering one of your emergency recovery codes.'
        : 'Enter the authentication code provided by your authenticator application.'
    "
  >
    <Head title="Two-factor authentication" />

    <form class="grid gap-5" @submit.prevent="submit">
      <div v-if="recovery" key="recovery_code" class="field">
        <label class="label" for="recovery_code">Recovery code</label>
        <input
          id="recovery_code"
          v-model="form.recovery_code"
          class="input"
          name="recovery_code"
          autocomplete="off"
          required
          autofocus
          v-focus
          :aria-invalid="form.errors.recovery_code ? 'true' : undefined"
          :aria-describedby="form.errors.recovery_code ? 'recovery_code-error' : undefined"
        />
        <InputError id="recovery_code-error" :message="form.errors.recovery_code" />
      </div>
      <div v-else key="code" class="field">
        <label class="label" for="code">Code</label>
        <input
          id="code"
          v-model="form.code"
          class="input"
          name="code"
          inputmode="numeric"
          autocomplete="one-time-code"
          required
          autofocus
          v-focus
          :aria-invalid="form.errors.code ? 'true' : undefined"
          :aria-describedby="form.errors.code ? 'code-error' : undefined"
        />
        <InputError id="code-error" :message="form.errors.code" />
      </div>

      <button type="submit" class="btn w-full" :disabled="form.processing">Continue</button>

      <button type="button" class="btn btn-ghost mx-auto" @click="toggle">
        {{ recovery ? 'Use an authentication code' : 'Use a recovery code' }}
      </button>
    </form>
  </AuthLayout>
</template>
