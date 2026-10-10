import { route, type Renderable } from '@orieljs/framework'
import NavLink from '../nav-link'

/**
 * The settings pages' frame: the heading, the Profile and Password tabs, then the page's sections. `current` is the
 * page's route: the component also renders on Live updates, where the request's route is Live's endpoint.
 */
export default function SettingsLayout({ current, children }: { current: 'profile.edit' | 'password.edit'; children?: Renderable }) {
  return (
    <div class="grid gap-8">
      <div class="grid gap-2">
        <h1 class="text-heading font-semibold">Settings</h1>
        <p class="text-dim">Manage your profile and account settings</p>
      </div>
      <nav aria-label="Settings" class="flex gap-5">
        <NavLink href={route('profile.edit', undefined, false)} current={current === 'profile.edit' && 'page'}>
          Profile
        </NavLink>
        <NavLink href={route('password.edit', undefined, false)} current={current === 'password.edit' && 'page'}>
          Password
        </NavLink>
      </nav>
      <div class="grid gap-8">{children}</div>
    </div>
  )
}
