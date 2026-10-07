import { route, useForm } from '@orieljs/inertia-react'
import { useRef, type FormEvent } from 'react'
import Field from '@/components/Field'

/** The profile page's last section: deleting the account, confirmed with the current password. */
export default function DeleteUser() {
  const passwordInput = useRef<HTMLInputElement>(null)
  const { data, setData, delete: destroy, processing, errors, reset } = useForm<{ password: string }>({
    password: '',
  })

  const deleteUser = (event: FormEvent) => {
    event.preventDefault()
    destroy(route('profile.destroy'), {
      preserveScroll: true,
      onError: () => passwordInput.current?.focus(),
      onFinish: () => reset(),
    })
  }

  return (
    <section className="card grid gap-5">
      <div className="grid gap-2">
        <h2 className="text-subheading font-semibold">Delete account</h2>
        <p className="text-dim">Delete your account and all of its resources</p>
      </div>

      <form className="grid gap-5" onSubmit={deleteUser}>
        <p className="text-ash">Please proceed with caution, this cannot be undone.</p>

        <Field
          ref={passwordInput}
          id="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          placeholder="Password"
          value={data.password}
          onChange={(event) => setData('password', event.target.value)}
          error={errors.password}
        />

        <button type="submit" className="btn btn-danger" disabled={processing}>
          Delete account
        </button>
      </form>
    </section>
  )
}
