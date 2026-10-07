/** A field's validation message, rendered only when there is one. */
export default function InputError({ message }: { message?: string }) {
  return message ? <p className="error">{message}</p> : null
}
