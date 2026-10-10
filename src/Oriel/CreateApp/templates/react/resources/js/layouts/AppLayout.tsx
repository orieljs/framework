import { isCurrentRoute, Link, route, usePage } from '@orieljs/inertia-react'
import type { ReactNode } from 'react'
import NavLink from '@/components/NavLink'

/** The signed-in pages' frame: the nav (Dashboard, Settings, the user's name, Log out), then the page. */
export default function AppLayout({ children }: { children: ReactNode }) {
  const { auth } = usePage().props

  return (
    <>
      <header>
        <nav aria-label="Main" className="mx-auto flex w-full max-w-page items-center gap-5 px-5 py-5">
          <NavLink href={route('dashboard')} current={isCurrentRoute('dashboard') && 'page'}>
            Dashboard
          </NavLink>
          <NavLink href={route('profile.edit')} current={isCurrentRoute('profile.edit', 'password.edit') && 'true'}>
            Settings
          </NavLink>
          <span className="ml-auto text-dim">{auth.user?.name}</span>
          <Link href={route('logout')} method="post" as="button" className="btn btn-secondary">
            Log out
          </Link>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-page px-5 py-20">{children}</main>
    </>
  )
}
