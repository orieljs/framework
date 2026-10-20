import { useForm } from '@orieljs/inertia-react'

/** A precognitive form: the title is validated by the server as it is typed, without running the action. */
export default function Precognition() {
  const form = useForm('post', '/precognition', { title: '' })
  return (
    <main data-page="Conformance/Precognition">
      <input name="title" value={form.data.title} onChange={(event) => form.setData('title', event.target.value)} onBlur={() => form.validate('title')} />
      <span data-testid="error">{form.errors.title ?? ''}</span>
      <span data-testid="valid">{form.valid('title') ? 'valid' : 'not yet'}</span>
    </main>
  )
}
