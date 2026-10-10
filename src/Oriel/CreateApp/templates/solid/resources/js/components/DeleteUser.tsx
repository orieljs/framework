import { route, useForm } from '@orieljs/inertia-solid'
import HeadingSmall from '@/components/HeadingSmall'
import InputError from '@/components/InputError'

/** The profile page's Delete account section: the user's password, then the account and its session are gone. */
export default function DeleteUser() {
  let passwordInput: HTMLInputElement | undefined
  const form = useForm<{ password: string }>({
    password: '',
  })

  const deleteUser = (event: SubmitEvent) => {
    event.preventDefault()
    form.delete(route('profile.destroy'), {
      preserveScroll: true,
      onError: () => passwordInput?.focus(),
      onFinish: () => form.reset(),
    })
  }

  return (
    <section class="card grid gap-5">
      <HeadingSmall title="Delete account" description="Delete your account and all of its resources" />

      <form class="grid gap-5" onSubmit={deleteUser}>
        <p class="text-ash">Please proceed with caution, this cannot be undone.</p>

        <div class="field">
          <label class="label" for="password">
            Password
          </label>
          <input
            ref={passwordInput}
            class="input"
            id="password"
            name="password"
            type="password"
            autocomplete="current-password"
            placeholder="Password"
            value={form.data.password}
            onInput={(event) => form.setData('password', event.currentTarget.value)}
            aria-invalid={form.errors.password ? 'true' : undefined}
            aria-describedby={form.errors.password ? 'password-error' : undefined}
          />
          <InputError id="password-error" message={form.errors.password} />
        </div>

        <button type="submit" class="btn btn-danger" disabled={form.processing}>
          Delete account
        </button>
      </form>
    </section>
  )
}
