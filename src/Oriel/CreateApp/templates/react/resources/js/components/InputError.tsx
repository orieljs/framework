/** A field's validation message, rendered only when there is one. Its id is what the input's aria-describedby names. */
export default function InputError({ id, message }: { id?: string; message?: string }) {
  return message ? (
    <p className="error" id={id}>
      {message}
    </p>
  ) : null
}
