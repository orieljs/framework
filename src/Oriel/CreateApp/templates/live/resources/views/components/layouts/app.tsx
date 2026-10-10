import { Live, request, route, type Renderable } from '@orieljs/framework'
import Logout from '../../../../app/Live/Actions/Logout'
import type { User } from '../../../../app/Models/User'
import Head from '../../partials/head'
import NavLink from '../nav-link'

/**
 * The signed-in pages' document (the dashboard and the settings pages): the nav (Dashboard, Settings, the user's
 * name, Log out), then the page. Live's default layout (config `live.layout`).
 */
export default function AppLayout({ title, children }: { title?: string; children?: Renderable }) {
  return (
    <html lang="en">
      <Head title={title} />
      <body class="min-h-screen antialiased">
        <header>
          <nav aria-label="Main" class="mx-auto flex w-full max-w-page items-center gap-5 px-5 py-5">
            <NavLink href={route('dashboard', undefined, false)} current={request().routeIs('dashboard') && 'page'}>
              Dashboard
            </NavLink>
            <NavLink href={route('profile.edit', undefined, false)} current={request().routeIs('profile.edit', 'password.edit') && 'true'}>
              Settings
            </NavLink>
            <span class="ml-auto text-dim">{request().user<User>()?.name}</span>
            <Live component={Logout} />
          </nav>
        </header>
        <main class="mx-auto w-full max-w-page px-5 py-20">{children}</main>
      </body>
    </html>
  )
}
