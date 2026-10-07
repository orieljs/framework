/** A status message ("Saved", a sent link, a reset password), rendered only when there is one. */
export default function Status({ message }: { message?: string }) {
  return message === undefined || message === '' ? null : (
    <p role="status" class="status">
      {message}
    </p>
  )
}
