import type { Renderable } from '@orieljs/framework'

interface FieldProps {
  /** The input's id and name, and the component property it is bound to (o:model). */
  id: string
  label: string
  type: 'text' | 'email' | 'password'
  autocomplete: string
  placeholder?: string
  required?: boolean
  autofocus?: boolean
  readonly?: boolean
  error?: string
  /** Shown on the label's row, after the label (the login page's "Forgot password?" link). */
  aside?: Renderable
}

/** A labelled input bound to the component property of the same name, with its validation message. */
export default function Field({ id, label, error, aside, ...input }: FieldProps) {
  const labelElement = (
    <label class="label" for={id}>
      {label}
    </label>
  )

  return (
    <div class="field">
      {aside === undefined ? (
        labelElement
      ) : (
        <div class="flex items-center">
          {labelElement}
          {aside}
        </div>
      )}
      <input class="input" id={id} name={id} o:model={id} {...input} />
      {error === undefined ? null : <p class="error">{error}</p>}
    </div>
  )
}
