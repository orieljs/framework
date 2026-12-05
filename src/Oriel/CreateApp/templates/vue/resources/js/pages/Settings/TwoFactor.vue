<script setup lang="ts">
import { route, useForm, usePage } from '@orieljs/inertia-vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import HeadingSmall from '@/components/HeadingSmall.vue'
import InputError from '@/components/InputError.vue'
import AppLayout from '@/layouts/AppLayout.vue'
import SettingsLayout from '@/layouts/SettingsLayout.vue'
import { fetchRecoveryCodes, fetchSetup, whilePageShown, type TwoFactorSetup } from '@/lib/two-factor'

const page = usePage<'Settings/TwoFactor'>()

const actions = useForm({})
const confirmation = useForm({ code: '' })

const confirm = () => {
  confirmation.post(route('two-factor.confirm'), {
    preserveScroll: true,
    preserveState: 'errors',
    onFinish: () => confirmation.reset(),
  })
}

// Fetched, never props: the setup key and QR code while setting up, the recovery codes once after a change.
const setup = ref<TwoFactorSetup | null>(null)
const codes = ref<string[] | null>(null)
let asked = 0

const load = () => {
  // An answer that arrives after the props changed, or after the page went, is dropped.
  const ask = ++asked
  if (page.props.settingUp) void fetchSetup().then((value) => ask === asked && (setup.value = value ?? null))
  else setup.value = null
  if (page.props.enabled && page.props.showRecoveryCodes) void fetchRecoveryCodes().then((value) => ask === asked && (codes.value = value ?? null))
  else codes.value = null
}

let stopWatching: (() => void) | undefined
onMounted(() => {
  load()
  // Put away for Back, the page drops what it fetched; brought back, it fetches again.
  stopWatching = whilePageShown(() => {
    setup.value = null
    codes.value = null
  }, load)
})
// Not immediate: an immediate watcher would run during server-side rendering. Three sources, each compared by value,
// so a props update that changes none of them (a wrong code at Confirm) fetches nothing.
watch([() => page.props.enabled, () => page.props.settingUp, () => page.props.showRecoveryCodes], load)

// The recovery codes as recovery-codes.txt, one a line.
const codesFile = computed(() => `data:text/plain;charset=utf-8,${encodeURIComponent(`${(codes.value ?? []).join('\n')}\n`)}`)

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

onBeforeUnmount(() => {
  asked++
  stopWatching?.()
  clearTimeout(timer)
})
</script>

<template>
  <AppLayout title="Two-factor settings">
    <SettingsLayout>
      <section class="card section">
        <HeadingSmall title="Two-factor authentication" description="Ask for a code from your authenticator app as well as your password when you log in" />

        <div class="form">
          <template v-if="page.props.enabled">
            <p class="text-sm text-body">Two-factor authentication is on. Logging in asks for a code from your app.</p>
            <div v-if="codes" class="grid gap-3">
              <p class="description">
                Store these recovery codes somewhere safe. Each one logs you in once if you lose your authenticator app, and they
                aren't shown again.
              </p>
              <ul role="list" aria-label="Recovery codes" class="recovery-codes">
                <li v-for="code in codes" :key="code">{{ code }}</li>
              </ul>
              <div class="actions">
                <a class="btn btn-quiet btn-sm" :href="codesFile" download="recovery-codes.txt">Download codes</a>
              </div>
            </div>
            <div class="actions">
              <button type="button" class="btn btn-quiet" :disabled="actions.processing" @click="actions.post(route('two-factor.regenerate-recovery-codes'), { preserveScroll: true, preserveState: false })">
                Regenerate recovery codes
              </button>
              <button type="button" class="btn btn-danger" :disabled="actions.processing" @click="actions.delete(route('two-factor.disable'), { preserveScroll: true, preserveState: false })">
                Disable two-factor
              </button>
            </div>
          </template>

          <template v-else-if="page.props.settingUp">
            <p class="text-sm text-body">Scan the QR code with your authenticator app, or type in the setup key, then enter the code it shows.</p>
            <img v-if="setup" class="qr-code" :src="setup.qrCode" alt="QR code" width="192" height="192" />
            <div v-if="setup" class="field">
              <label class="label" for="setup_key">Setup key</label>
              <div class="setup-key">
                <input id="setup_key" class="input" readonly :value="setup.secretKey" />
                <button type="button" class="btn btn-quiet btn-sm" @click="copy(setup.secretKey)">{{ copied ? 'Copied' : 'Copy' }}</button>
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
                <button type="button" class="btn btn-ghost" :disabled="actions.processing" @click="actions.delete(route('two-factor.disable'), { preserveScroll: true, preserveState: false })">
                  Cancel
                </button>
              </div>
            </form>
          </template>

          <template v-else>
            <p class="text-sm text-body">When it's on, logging in asks for a code from an authenticator app on your phone as well as your password.</p>
            <div class="actions">
              <button type="button" class="btn" :disabled="actions.processing" @click="actions.post(route('two-factor.enable'), { preserveScroll: true, preserveState: false })">
                Enable two-factor
              </button>
            </div>
          </template>
        </div>
      </section>
    </SettingsLayout>
  </AppLayout>
</template>
