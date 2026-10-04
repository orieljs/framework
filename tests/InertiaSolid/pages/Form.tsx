import { route, useForm } from '@orieljs/inertia-solid'

const url = route as unknown as (name: string) => string

export default function Form() {
  const form = useForm({ title: '' })
  return (
    <main data-page="Conformance/Form">
      <input name="title" value={form.data.title} onInput={(event) => form.setData('title', event.currentTarget.value)} />
      <span data-testid="error-title">{form.errors.title ?? ''}</span>
      <span data-testid="processing">{form.processing ? 'busy' : 'idle'}</span>
      <button data-testid="submit" onClick={() => form.post(url('form.store'))}>Save</button>
    </main>
  )
}
