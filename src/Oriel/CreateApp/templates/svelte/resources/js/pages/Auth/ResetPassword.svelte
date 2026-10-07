<script lang="ts">
  import { route, useForm, type PageProps } from '@orieljs/inertia-svelte'
  import InputError from '../../components/InputError.svelte'
  import AuthLayout from '../../layouts/AuthLayout.svelte'

  let { email, token }: PageProps<'Auth/ResetPassword'> = $props()

  const form = useForm(() => ({
    token,
    email,
    password: '',
    password_confirmation: '',
  }))

  function submit(event: SubmitEvent) {
    event.preventDefault()
    form.post(route('password.store'), {
      onFinish: () => form.reset('password', 'password_confirmation'),
    })
  }
</script>

<svelte:head>
  <title>Reset password</title>
</svelte:head>

<AuthLayout title="Reset password" description="Please enter your new password below">
  <form class="card grid gap-5" onsubmit={submit}>
    <div class="field">
      <label class="label" for="email">Email</label>
      <input class="input" id="email" name="email" type="email" autocomplete="email" readonly bind:value={form.email} />
      <InputError message={form.errors.email} />
    </div>

    <div class="field">
      <label class="label" for="password">Password</label>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        class="input"
        id="password"
        name="password"
        type="password"
        autocomplete="new-password"
        placeholder="Password"
        autofocus
        bind:value={form.password}
      />
      <InputError message={form.errors.password} />
    </div>

    <div class="field">
      <label class="label" for="password_confirmation">Confirm password</label>
      <input
        class="input"
        id="password_confirmation"
        name="password_confirmation"
        type="password"
        autocomplete="new-password"
        placeholder="Confirm password"
        bind:value={form.password_confirmation}
      />
      <InputError message={form.errors.password_confirmation} />
    </div>

    <button type="submit" class="btn w-full" disabled={form.processing}>Reset password</button>
  </form>
</AuthLayout>
