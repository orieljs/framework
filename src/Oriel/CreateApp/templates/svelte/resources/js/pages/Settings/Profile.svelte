<script lang="ts">
  import { Link, route, useForm, type PageProps } from '@orieljs/inertia-svelte'
  import DeleteUser from '../../components/DeleteUser.svelte'
  import HeadingSmall from '../../components/HeadingSmall.svelte'
  import InputError from '../../components/InputError.svelte'
  import AppLayout from '../../layouts/AppLayout.svelte'
  import SettingsLayout from '../../layouts/SettingsLayout.svelte'

  let { mustVerifyEmail, status, auth }: PageProps<'Settings/Profile'> = $props()

  const form = useForm(() => ({
    name: auth.user!.name,
    email: auth.user!.email,
  }))

  function submit(event: SubmitEvent) {
    event.preventDefault()
    form.patch(route('profile.update'), {
      preserveScroll: true,
    })
  }
</script>

<svelte:head>
  <title>Profile settings</title>
</svelte:head>

<AppLayout>
  <SettingsLayout>
    <section class="card grid gap-5">
      <HeadingSmall title="Profile information" description="Update your name and email address" />

      <form class="grid gap-5" onsubmit={submit}>
        <div class="field">
          <label class="label" for="name">Name</label>
          <input
            class="input"
            id="name"
            name="name"
            type="text"
            autocomplete="name"
            placeholder="Full name"
            required
            bind:value={form.name}
          />
          <InputError message={form.errors.name} />
        </div>

        <div class="field">
          <label class="label" for="email">Email address</label>
          <input
            class="input"
            id="email"
            name="email"
            type="email"
            autocomplete="username"
            placeholder="Email address"
            required
            bind:value={form.email}
          />
          <InputError message={form.errors.email} />
        </div>

        {#if mustVerifyEmail && auth.user?.email_verified_at === null}
          <p class="text-ash">
            Your email address is unverified.
            <Link href={route('verification.send')} method="post" as="button" class="link">
              Click here to re-send the verification email.
            </Link>
          </p>

          {#if status === 'verification-link-sent'}
            <p role="status" class="status">A new verification link has been sent to your email address.</p>
          {/if}
        {/if}

        <div class="flex items-center gap-5">
          <button type="submit" class="btn" disabled={form.processing}>Save</button>

          {#if form.recentlySuccessful}
            <p role="status" class="status">Saved</p>
          {/if}
        </div>
      </form>
    </section>

    <DeleteUser />
  </SettingsLayout>
</AppLayout>
