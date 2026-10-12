import { isCurrentRoute, Link, route, usePage } from '@orieljs/inertia-react'
import type { ReactNode } from 'react'
import Brand from '@/components/Brand'
import Status from '@/components/Status'

interface AuthLayoutProps {
  title: string
  description: string
  /** The page's status message ("A reset link will be sent ..."), shown in the card's status region. */
  status?: string
  children: ReactNode
}

/**
 * The guest pages: the sky, the brand with Log in and Register (except the page's own), then the glass card with the
 * page's heading and description, the status region and the form.
 */
export default function AuthLayout({ title, description, status, children }: AuthLayoutProps) {
  const { auth } = usePage().props

  return (
    <div className="sky">
      <header className="sky-header">
        <Brand href="/" />
        {auth.user === null ? (
          <nav aria-label="Guest" className="flex items-center gap-2.5">
            {isCurrentRoute('login') ? null : (
              <Link className="btn btn-ghost" href={route('login')}>
                Log in
              </Link>
            )}
            {isCurrentRoute('register') ? null : (
              <Link className="btn btn-sm" href={route('register')}>
                Register
              </Link>
            )}
          </nav>
        ) : null}
      </header>
      <main className="mx-auto grid w-full max-w-[460px] flex-1 content-center px-5 pt-4 pb-16">
        <div className="glass grid gap-8">
          <div className="grid gap-2">
            <h1 className="text-heading font-semibold">{title}</h1>
            <p className="description">{description}</p>
          </div>
          <Status message={status} />
          {children}
        </div>
      </main>
    </div>
  )
}
