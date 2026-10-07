/** A status message ("Saved", "A reset link will be sent ..."), announced to screen readers; rendered only when there is one. */
export default function Status({ message }: { message?: string }) {
  return message ? (
    <p role="status" className="status">
      {message}
    </p>
  ) : null
}
