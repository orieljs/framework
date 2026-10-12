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
    <section className="card card-danger section">
      <div className="grid content-start gap-1">
        <h2 className="section-title">Delete account</h2>
        <p className="description">Delete your account and all of its resources</p>
      </div>

      <form className="form" onSubmit={deleteUser}>
        <p className="text-sm text-body">Please proceed with caution, this cannot be undone.</p>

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

        <div>
          <button type="submit" className="btn btn-danger" disabled={processing}>
            Delete account
          </button>
        </div>
      </form>
    </section>
  )
}
