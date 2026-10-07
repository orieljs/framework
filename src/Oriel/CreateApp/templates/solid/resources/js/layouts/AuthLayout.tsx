import type { JSX } from 'solid-js'

interface AuthLayoutProps {
  title: string
  description: string
  children?: JSX.Element
}

/** The column around the auth pages: the page's heading and description, then its form. */
export default function AuthLayout(props: AuthLayoutProps) {
  return (
    <main class="mx-auto grid w-full max-w-md gap-8 px-5 py-20">
      <div class="grid gap-2">
        <h1 class="text-heading font-semibold">{props.title}</h1>
        <p class="text-dim">{props.description}</p>
      </div>
      {props.children}
    </main>
  )
}
