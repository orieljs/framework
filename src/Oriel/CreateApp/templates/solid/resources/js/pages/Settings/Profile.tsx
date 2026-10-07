import { Head, Link, route, useForm, type PageProps } from '@orieljs/inertia-solid'
import { Show } from 'solid-js'
import DeleteUser from '../../components/DeleteUser'
import HeadingSmall from '../../components/HeadingSmall'
import InputError from '../../components/InputError'
import AppLayout from '../../layouts/AppLayout'
import SettingsLayout from '../../layouts/SettingsLayout'

interface ProfileForm {
  name: string
  email: string
}

export default function Profile(props: PageProps<'Settings/Profile'>) {
  const form = useForm<ProfileForm>({
    name: props.auth.user?.name ?? '',
    email: props.auth.user?.email ?? '',
  })

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    form.patch(route('profile.update'), {
      preserveScroll: true,
    })
  }

  return (
    <>
      <Head title="Profile settings" />

      <section class="card grid gap-5">
        <HeadingSmall title="Profile information" description="Update your name and email address" />

        <form class="grid gap-5" onSubmit={submit}>
          <div class="field">
            <label class="label" for="name">
              Name
            </label>
            <input
              class="input"
              id="name"
              name="name"
              type="text"
              autocomplete="name"
              placeholder="Full name"
              required
              value={form.data.name}
              onInput={(event) => form.setData('name', event.currentTarget.value)}
            />
            <InputError message={form.errors.name} />
          </div>

          <div class="field">
            <label class="label" for="email">
              Email address
            </label>
            <input
              class="input"
              id="email"
              name="email"
              type="email"
              autocomplete="username"
              placeholder="Email address"
              required
              value={form.data.email}
              onInput={(event) => form.setData('email', event.currentTarget.value)}
            />
            <InputError message={form.errors.email} />
          </div>

          <Show when={props.mustVerifyEmail && props.auth.user?.email_verified_at === null}>
            <p class="text-ash">
              Your email address is unverified.{' '}
              <Link href={route('verification.send')} method="post" as="button" class="link">
                Click here to re-send the verification email.
              </Link>
            </p>

            <Show when={props.status === 'verification-link-sent'}>
              <p role="status" class="status">
                A new verification link has been sent to your email address.
              </p>
            </Show>
          </Show>

          <div class="flex items-center gap-5">
            <button type="submit" class="btn" disabled={form.processing}>
              Save
            </button>

            <Show when={form.recentlySuccessful}>
              <p role="status" class="status">
                Saved
              </p>
            </Show>
          </div>
        </form>
      </section>

      <DeleteUser />
    </>
  )
}

Profile.layout = [AppLayout, SettingsLayout]
