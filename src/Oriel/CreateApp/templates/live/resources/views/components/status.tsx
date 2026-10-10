/**
 * A status region ("Saved", a sent link, a reset password). It is always rendered, empty until there is a message,
 * so screen readers announce the message when an update brings it.
 */
export default function Status({ message }: { message?: string }) {
  return (
    <p role="status" class="status">
      {message}
    </p>
  )
}
