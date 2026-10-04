import { route, useForm } from '@orieljs/inertia-react'

export default function Form() {
  const form = useForm({ title: '' })
  return (
    <main data-page="Conformance/Form">
      <input name="title" value={form.data.title} onChange={(event) => form.setData('title', event.target.value)} />
      <span data-testid="error-title">{form.errors.title ?? ''}</span>
      <span data-testid="processing">{form.processing ? 'busy' : 'idle'}</span>
      <button data-testid="submit" onClick={() => form.post(route('form.store'))}>
        Save
      </button>
    </main>
  )
}
