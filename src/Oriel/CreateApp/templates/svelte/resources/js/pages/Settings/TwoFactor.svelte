<script lang="ts">
  import { route, useForm, type PageProps } from '@orieljs/inertia-svelte'
  import { flushSync, onMount, untrack } from 'svelte'
  import HeadingSmall from '@/components/HeadingSmall.svelte'
  import InputError from '@/components/InputError.svelte'
  import AppLayout from '@/layouts/AppLayout.svelte'
  import SettingsLayout from '@/layouts/SettingsLayout.svelte'
  import { fetchRecoveryCodes, fetchSetup, whilePageShown, type TwoFactorSetup } from '@/lib/two-factor'

  let { enabled, settingUp, showRecoveryCodes }: PageProps<'Settings/TwoFactor'> = $props()

  // Fetched, never props: the setup key and QR code while setting up, the recovery codes once after a change.
  let setup = $state<TwoFactorSetup | null>(null)
  let codes = $state<string[] | null>(null)
  let asked = 0

  function load() {
    // An answer that arrives after the props changed, or after the page went, is dropped.
    const ask = ++asked
    if (settingUp) void fetchSetup().then((value) => ask === asked && (setup = value ?? null))
    else setup = null
    if (enabled && showRecoveryCodes) void fetchRecoveryCodes().then((value) => ask === asked && (codes = value ?? null))
    else codes = null
  }

  // The three props as one value, compared as a whole: a props update that changes none of them (a wrong code at
  // Confirm) fetches nothing.
  let shown = $derived(`${enabled}|${settingUp}|${showRecoveryCodes}`)

  // Runs in the browser only, again whenever that value changes.
  $effect(() => {
    void shown
    untrack(load)
    return () => {
      asked++
    }
  })

  // Put away for Back, the page drops what it fetched before it freezes; brought back, it fetches again.
  onMount(() =>
    whilePageShown(
      () =>
        flushSync(() => {
          setup = null
          codes = null
        }),
      load,
    ),
  )

  const actions = useForm({})
  const confirmation = useForm({ code: '' })

  function confirm(event: SubmitEvent) {
    event.preventDefault()
    confirmation.post(route('two-factor.confirm'), {
      preserveScroll: true,
      preserveState: 'errors',
      onFinish: () => confirmation.reset(),
    })
  }

  // The recovery codes as recovery-codes.txt, one a line.
  let codesFile = $derived(`data:text/plain;charset=utf-8,${encodeURIComponent(`${(codes ?? []).join('\n')}\n`)}`)

  // The setup key's Copy button says "Copied" for two seconds, also in the polite live region after it.
  let copied = $state(false)

  $effect(() => {
    if (!copied) return
    const timer = setTimeout(() => (copied = false), 2000)
    return () => clearTimeout(timer)
  })

  function copy(secret: string) {
    void navigator.clipboard?.writeText(secret).then(
      () => (copied = true),
      () => {},
    )
  }
</script>

<AppLayout title="Two-factor settings">
  <SettingsLayout>
    <section class="card section">
      <HeadingSmall title="Two-factor authentication" description="Ask for a code from your authenticator app as well as your password when you log in" />

      <div class="form">
        {#if enabled}
          <p class="text-sm text-body">Two-factor authentication is on. Logging in asks for a code from your app.</p>
          {#if codes}
            <div class="grid gap-3">
              <p class="description">
                Store these recovery codes somewhere safe. Each one logs you in once if you lose your authenticator app, and they
                aren't shown again.
              </p>
              <ul role="list" aria-label="Recovery codes" class="recovery-codes">
                {#each codes as code (code)}
                  <li>{code}</li>
                {/each}
              </ul>
              <div class="actions">
                <a class="btn btn-quiet btn-sm" href={codesFile} download="recovery-codes.txt">Download codes</a>
              </div>
            </div>
          {/if}
          <div class="actions">
            <button type="button" class="btn btn-quiet" disabled={actions.processing} onclick={() => actions.post(route('two-factor.regenerate-recovery-codes'), { preserveScroll: true, preserveState: false })}>
              Regenerate recovery codes
            </button>
            <button type="button" class="btn btn-danger" disabled={actions.processing} onclick={() => actions.delete(route('two-factor.disable'), { preserveScroll: true, preserveState: false })}>
              Disable two-factor
            </button>
          </div>
        {:else if settingUp}
          <p class="text-sm text-body">Scan the QR code with your authenticator app, or type in the setup key, then enter the code it shows.</p>
          {#if setup}
            {@const key = setup.secretKey}
            <img class="qr-code" src={setup.qrCode} alt="QR code" width="192" height="192" />
            <div class="field">
              <label class="label" for="setup_key">Setup key</label>
              <div class="setup-key">
                <input class="input" id="setup_key" readonly value={key} />
                <button type="button" class="btn btn-quiet btn-sm" onclick={() => copy(key)}>{copied ? 'Copied' : 'Copy'}</button>
                <span class="sr-only" aria-live="polite">{copied ? 'Copied' : ''}</span>
              </div>
            </div>
          {/if}
          <form class="grid gap-4" onsubmit={confirm}>
            <div class="field">
              <label class="label" for="code">Code</label>
              <input
                class="input"
                id="code"
                name="code"
                inputmode="numeric"
                autocomplete="one-time-code"
                required
                bind:value={confirmation.code}
                aria-invalid={confirmation.errors.code ? 'true' : undefined}
                aria-describedby={confirmation.errors.code ? 'code-error' : undefined}
              />
              <InputError id="code-error" message={confirmation.errors.code} />
            </div>
            <div class="actions">
              <button type="submit" class="btn" disabled={confirmation.processing}>Confirm</button>
              <button type="button" class="btn btn-ghost" disabled={actions.processing} onclick={() => actions.delete(route('two-factor.disable'), { preserveScroll: true, preserveState: false })}>
                Cancel
              </button>
            </div>
          </form>
        {:else}
          <p class="text-sm text-body">When it's on, logging in asks for a code from an authenticator app on your phone as well as your password.</p>
          <div class="actions">
            <button type="button" class="btn" disabled={actions.processing} onclick={() => actions.post(route('two-factor.enable'), { preserveScroll: true, preserveState: false })}>
              Enable two-factor
            </button>
          </div>
        {/if}
      </div>
    </section>
  </SettingsLayout>
</AppLayout>
