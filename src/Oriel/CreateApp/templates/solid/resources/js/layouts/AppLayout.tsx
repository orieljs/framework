import { Link, route, usePage } from '@orieljs/inertia-solid'
import type { JSX } from 'solid-js'
import NavLink from '@/components/NavLink'

/**
 * The signed-in frame: the nav (Dashboard, Settings, the user's name, Log out) above the page. A persistent layout
 * (`Page.layout = AppLayout`): it stays mounted while the user moves between the pages that use it.
 */
export default function AppLayout(props: { children?: JSX.Element }) {
  const page = usePage()

  return (
    <>
      <header>
        <nav aria-label="Main" class="mx-auto flex w-full max-w-page items-center gap-5 px-5 py-5">
          <NavLink href={route('dashboard')} routes={['dashboard']}>
            Dashboard
          </NavLink>
          <NavLink href={route('profile.edit')} routes={['profile.edit', 'password.edit']} current="true">
            Settings
          </NavLink>
          <span class="ml-auto text-dim">{page.props.auth.user?.name}</span>
          <Link href={route('logout')} method="post" as="button" class="btn btn-secondary">
            Log out
          </Link>
        </nav>
      </header>
      <main class="mx-auto w-full max-w-page px-5 py-20">{props.children}</main>
    </>
  )
}
