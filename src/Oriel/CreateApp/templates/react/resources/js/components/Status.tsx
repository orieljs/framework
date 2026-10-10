/**
 * A status region ("Saved", "A reset link will be sent ..."). It is always rendered, empty until there is a message,
 * so screen readers announce the message when an update brings it.
 */
export default function Status({ message }: { message?: string }) {
  return (
    <p role="status" className="status">
      {message}
    </p>
  )
}
