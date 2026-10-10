import type { JSX } from 'solid-js'

interface AuthLayoutProps {
  title: string
  description: string
  /** The page's status message ("A reset link will be sent ..."), shown in the column's status region. */
  status?: string
  children?: JSX.Element
}

/**
 * The column around the auth pages: the page's heading and description, the status region, then its form. The
 * region is always there, so screen readers announce a message when an update brings it.
 */
export default function AuthLayout(props: AuthLayoutProps) {
  return (
    <main class="mx-auto grid w-full max-w-md gap-8 px-5 py-20">
      <div class="grid gap-2">
        <h1 class="text-heading font-semibold">{props.title}</h1>
        <p class="text-dim">{props.description}</p>
      </div>
      <p role="status" class="status">
        {props.status}
      </p>
      {props.children}
    </main>
  )
}
