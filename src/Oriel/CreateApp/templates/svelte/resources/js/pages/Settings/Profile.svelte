<script lang="ts">
  import { Link, route, useForm, type PageProps } from '@orieljs/inertia-svelte'
  import AppHead from '@/components/AppHead.svelte'
  import DeleteUser from '@/components/DeleteUser.svelte'
  import HeadingSmall from '@/components/HeadingSmall.svelte'
  import InputError from '@/components/InputError.svelte'
  import AppLayout from '@/layouts/AppLayout.svelte'
  import SettingsLayout from '@/layouts/SettingsLayout.svelte'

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

<AppHead title="Profile settings" />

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
            aria-invalid={form.errors.name ? 'true' : undefined}
            aria-describedby={form.errors.name ? 'name-error' : undefined}
          />
          <InputError id="name-error" message={form.errors.name} />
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
            aria-invalid={form.errors.email ? 'true' : undefined}
            aria-describedby={form.errors.email ? 'email-error' : undefined}
          />
          <InputError id="email-error" message={form.errors.email} />
        </div>

        {#if mustVerifyEmail && auth.user?.email_verified_at === null}
          <p class="text-ash">
            Your email address is unverified.
            <Link href={route('verification.send')} method="post" as="button" class="link">
              Click here to re-send the verification email.
            </Link>
          </p>

          <p role="status" class="status">{status === 'verification-link-sent' ? 'A new verification link has been sent to your email address.' : ''}</p>
        {/if}

        <div class="flex items-center gap-5">
          <button type="submit" class="btn" disabled={form.processing}>Save</button>

          <p role="status" class="status">{form.recentlySuccessful ? 'Saved' : ''}</p>
        </div>
      </form>
    </section>

    <DeleteUser />
  </SettingsLayout>
</AppLayout>
