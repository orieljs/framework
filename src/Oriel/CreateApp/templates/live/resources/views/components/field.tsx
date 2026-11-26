import type { Renderable } from '@orieljs/framework'

interface FieldProps {
  /** The input's id and name, and the component property it is bound to (o:model). */
  id: string
  label: string
  type: 'text' | 'email' | 'password'
  /** A code's keyboard on a phone. */
  inputmode?: 'numeric'
  autocomplete: string
  placeholder?: string
  required?: boolean
  autofocus?: boolean
  readonly?: boolean
  error?: string
  /** Shown on the label's row, after the label (the login page's "Forgot password?" link). */
  aside?: Renderable
}

/**
 * A labelled input bound to the component property of the same name, with its validation message. With an error, the
 * input is marked invalid and described by the message.
 */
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
      <input
        class="input"
        id={id}
        name={id}
        o:model={id}
        aria-invalid={error === undefined ? undefined : 'true'}
        aria-describedby={error === undefined ? undefined : `${id}-error`}
        {...input}
      />
      {error === undefined ? null : (
        <p class="error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  )
}
