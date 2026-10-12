import type { Renderable } from '@orieljs/framework'
import Status from './status'

interface AuthPageProps {
  title: string
  description: string
  /** The page's status message ("A reset link will be sent ..."), shown in the card's status region. */
  status?: string
  children?: Renderable
}

/**
 * An auth page's card on the sky: its heading and description, the status region, then its form. The root element
 * of the auth components.
 */
export default function AuthPage({ title, description, status, children }: AuthPageProps) {
  return (
    <main class="mx-auto grid w-full max-w-[460px] flex-1 content-center px-5 pt-4 pb-16">
      <div class="glass grid gap-8">
        <div class="grid gap-2">
          <h1 class="text-heading font-semibold">{title}</h1>
          <p class="description">{description}</p>
        </div>
        <Status message={status} />
        {children}
      </div>
    </main>
  )
}
