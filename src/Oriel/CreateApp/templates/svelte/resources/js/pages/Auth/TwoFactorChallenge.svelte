<script lang="ts">
  import { page, route, useForm } from '@orieljs/inertia-svelte'
  import { tick } from 'svelte'
  import AppHead from '@/components/AppHead.svelte'
  import InputError from '@/components/InputError.svelte'
  import AuthLayout from '@/layouts/AuthLayout.svelte'

  // A wrong recovery code comes back to the recovery code field.
  let recovery = $state(page.props.errors.recovery_code !== undefined)

  const form = useForm({ code: '', recovery_code: '' })

  let codeInput = $state<HTMLInputElement>()
  let recoveryInput = $state<HTMLInputElement>()

  function submit(event: SubmitEvent) {
    event.preventDefault()
    form.post(route('two-factor.login.store'), {
      onFinish: () => form.reset(),
    })
  }

  // The other field replaces this one: focus it once it's there (autofocus applies on a document load only).
  async function toggle() {
    recovery = !recovery
    form.clearErrors()
    form.reset()
    await tick()
    const shown = recovery ? recoveryInput : codeInput
    shown?.focus()
  }
</script>

<AppHead title="Two-factor authentication" />

<AuthLayout
  title={recovery ? 'Recovery code' : 'Authentication code'}
  description={recovery
    ? 'Please confirm access to your account by entering one of your emergency recovery codes.'
    : 'Enter the authentication code provided by your authenticator application.'}
>
  <form class="grid gap-5" onsubmit={submit}>
    {#if recovery}
      <div class="field">
        <label class="label" for="recovery_code">Recovery code</label>
        <!-- svelte-ignore a11y_autofocus -->
        <input
          class="input"
          id="recovery_code"
          name="recovery_code"
          autocomplete="off"
          required
          autofocus
          bind:this={recoveryInput}
          bind:value={form.recovery_code}
          aria-invalid={form.errors.recovery_code ? 'true' : undefined}
          aria-describedby={form.errors.recovery_code ? 'recovery_code-error' : undefined}
        />
        <InputError id="recovery_code-error" message={form.errors.recovery_code} />
      </div>
    {:else}
      <div class="field">
        <label class="label" for="code">Code</label>
        <!-- svelte-ignore a11y_autofocus -->
        <input
          class="input"
          id="code"
          name="code"
          inputmode="numeric"
          autocomplete="one-time-code"
          required
          autofocus
          bind:this={codeInput}
          bind:value={form.code}
          aria-invalid={form.errors.code ? 'true' : undefined}
          aria-describedby={form.errors.code ? 'code-error' : undefined}
        />
        <InputError id="code-error" message={form.errors.code} />
      </div>
    {/if}

    <button type="submit" class="btn w-full" disabled={form.processing}>Continue</button>

    <button type="button" class="btn btn-ghost mx-auto" onclick={toggle}>
      {recovery ? 'Use an authentication code' : 'Use a recovery code'}
    </button>
  </form>
</AuthLayout>
