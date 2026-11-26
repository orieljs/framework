<script setup lang="ts">
import { route, useForm, usePage } from '@orieljs/inertia-vue'
import { computed, onBeforeUnmount, ref } from 'vue'
import HeadingSmall from '@/components/HeadingSmall.vue'
import InputError from '@/components/InputError.vue'
import AppLayout from '@/layouts/AppLayout.vue'
import SettingsLayout from '@/layouts/SettingsLayout.vue'

const page = usePage<'Settings/TwoFactor'>()

const actions = useForm({})
const confirmation = useForm({ code: '' })

const confirm = () => {
  confirmation.post(route('two-factor.confirm'), {
    preserveScroll: true,
    onFinish: () => confirmation.reset(),
  })
}

// The recovery codes as recovery-codes.txt, one a line.
const codesFile = computed(() => `data:text/plain;charset=utf-8,${encodeURIComponent(`${(page.props.recoveryCodes ?? []).join('\n')}\n`)}`)

// The setup key's Copy button says "Copied" for two seconds, also in the polite live region after it.
const copied = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

const copy = (secret: string) => {
  void navigator.clipboard?.writeText(secret).then(
    () => {
      copied.value = true
      clearTimeout(timer)
      timer = setTimeout(() => (copied.value = false), 2000)
    },
    () => {},
  )
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <AppLayout title="Two-factor settings">
    <SettingsLayout>
      <section class="card section">
        <HeadingSmall title="Two-factor authentication" description="Ask for a code from your authenticator app as well as your password when you log in" />

        <div class="form">
          <template v-if="page.props.enabled">
            <p class="text-sm text-body">Two-factor authentication is on. Logging in asks for a code from your app.</p>
            <div v-if="page.props.recoveryCodes" class="grid gap-3">
              <p class="description">
                Store these recovery codes somewhere safe. Each one logs you in once if you lose your authenticator app, and they
                aren't shown again.
              </p>
              <ul role="list" aria-label="Recovery codes" class="recovery-codes">
                <li v-for="code in page.props.recoveryCodes" :key="code">{{ code }}</li>
              </ul>
              <div class="actions">
                <a class="btn btn-quiet btn-sm" :href="codesFile" download="recovery-codes.txt">Download codes</a>
              </div>
            </div>
            <div class="actions">
              <button type="button" class="btn btn-quiet" :disabled="actions.processing" @click="actions.post(route('two-factor.regenerate-recovery-codes'), { preserveScroll: true })">
                Regenerate recovery codes
              </button>
              <button type="button" class="btn btn-danger" :disabled="actions.processing" @click="actions.delete(route('two-factor.disable'), { preserveScroll: true })">
                Disable two-factor
              </button>
            </div>
          </template>

          <template v-else-if="page.props.setup">
            <p class="text-sm text-body">Scan the QR code with your authenticator app, or type in the setup key, then enter the code it shows.</p>
            <img class="qr-code" :src="page.props.setup.qrCode" alt="QR code" width="192" height="192" />
            <div class="field">
              <label class="label" for="setup_key">Setup key</label>
              <div class="setup-key">
                <input id="setup_key" class="input" readonly :value="page.props.setup.secret" />
                <button type="button" class="btn btn-quiet btn-sm" @click="copy(page.props.setup.secret)">{{ copied ? 'Copied' : 'Copy' }}</button>
                <span class="sr-only" aria-live="polite">{{ copied ? 'Copied' : '' }}</span>
              </div>
            </div>
            <form class="grid gap-4" @submit.prevent="confirm">
              <div class="field">
                <label class="label" for="code">Code</label>
                <input
                  id="code"
                  v-model="confirmation.code"
                  class="input"
                  name="code"
                  inputmode="numeric"
                  autocomplete="one-time-code"
                  required
                  :aria-invalid="confirmation.errors.code ? 'true' : undefined"
                  :aria-describedby="confirmation.errors.code ? 'code-error' : undefined"
                />
                <InputError id="code-error" :message="confirmation.errors.code" />
              </div>
              <div class="actions">
                <button type="submit" class="btn" :disabled="confirmation.processing">Confirm</button>
                <button type="button" class="btn btn-ghost" :disabled="actions.processing" @click="actions.delete(route('two-factor.disable'), { preserveScroll: true })">
                  Cancel
                </button>
              </div>
            </form>
          </template>

          <template v-else>
            <p class="text-sm text-body">When it's on, logging in asks for a code from an authenticator app on your phone as well as your password.</p>
            <div class="actions">
              <button type="button" class="btn" :disabled="actions.processing" @click="actions.post(route('two-factor.enable'), { preserveScroll: true })">
                Enable two-factor
              </button>
            </div>
          </template>
        </div>
      </section>
    </SettingsLayout>
  </AppLayout>
</template>
