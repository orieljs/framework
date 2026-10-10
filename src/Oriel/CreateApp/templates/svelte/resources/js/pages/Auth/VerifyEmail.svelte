<script lang="ts">
  import { Link, route, useForm, type PageProps } from '@orieljs/inertia-svelte'
  import AppHead from '@/components/AppHead.svelte'
  import AuthLayout from '@/layouts/AuthLayout.svelte'

  let { status }: PageProps<'Auth/VerifyEmail'> = $props()

  const form = useForm({})

  function submit(event: SubmitEvent) {
    event.preventDefault()
    form.post(route('verification.send'))
  }
</script>

<AppHead title="Email verification" />

<AuthLayout
  title="Verify email"
  description="Please verify your email address by clicking on the link we just emailed to you."
  status={status === 'verification-link-sent' ? 'A new verification link has been sent to the email address you provided during registration.' : undefined}
>
  <form class="card grid gap-5" onsubmit={submit}>
    <button type="submit" class="btn w-full" disabled={form.processing}>Resend verification email</button>
  </form>

  <Link href={route('logout')} method="post" as="button" class="btn btn-secondary mx-auto">Log out</Link>
</AuthLayout>
