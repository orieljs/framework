import type { ComponentProps, ReactNode } from 'react'
import InputError from '@/components/InputError'

interface FieldProps extends ComponentProps<'input'> {
  id: string
  label: string
  error?: string
  /** Shown on the label's row, after the label (the login page's "Forgot password?" link). */
  aside?: ReactNode
}

/**
 * A labelled input with its validation message. The input's name defaults to its id. With an error, the input is
 * marked invalid and described by the message.
 */
export default function Field({ id, label, error, aside, name = id, ...input }: FieldProps) {
  const labelElement = (
    <label className="label" htmlFor={id}>
      {label}
    </label>
  )

  return (
    <div className="field">
      {aside ? (
        <div className="flex items-center">
          {labelElement}
          {aside}
        </div>
      ) : (
        labelElement
      )}
      <input
        className="input"
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        {...input}
      />
      <InputError id={`${id}-error`} message={error} />
    </div>
  )
}
