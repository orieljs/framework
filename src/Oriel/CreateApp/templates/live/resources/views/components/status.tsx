/**
 * A status region ("Saved", a sent link, a reset password). It is always rendered, empty until there is a message,
 * so screen readers announce the message when an update brings it; `o:announce` announces it again when an action
 * brings the same message.
 */
export default function Status({ message }: { message?: string }) {
  return (
    <p role="status" class="status" o:announce>
      {message}
    </p>
  )
}
