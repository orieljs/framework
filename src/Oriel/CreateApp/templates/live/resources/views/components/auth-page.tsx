import type { Renderable } from '@orieljs/framework'
import Status from './status'

interface AuthPageProps {
  title: string
  description: string
  /** The page's status message ("A reset link will be sent ..."), shown in the column's status region. */
  status?: string
  children?: Renderable
}

/**
 * An auth page's column: its heading and description, the status region, then its form. The root element of the
 * auth components.
 */
export default function AuthPage({ title, description, status, children }: AuthPageProps) {
  return (
    <main class="mx-auto grid w-full max-w-md gap-8 px-5 py-20">
      <div class="grid gap-2">
        <h1 class="text-heading font-semibold">{title}</h1>
        <p class="text-dim">{description}</p>
      </div>
      <Status message={status} />
      {children}
    </main>
  )
}
