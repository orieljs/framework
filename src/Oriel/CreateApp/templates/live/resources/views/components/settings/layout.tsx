import { route, type Renderable } from '@orieljs/framework'
import NavLink from '../nav-link'

type SettingsPage = 'profile.edit' | 'password.edit' | 'two-factor.show' | 'appearance.edit'

/**
 * The settings pages' frame: the heading, the Profile, Password, Two-factor and Appearance tabs, then the page's sections.
 * `current` is the page's route: the component also renders on Live updates, where the request's route is Live's
 * endpoint.
 */
export default function SettingsLayout({ current, children }: { current: SettingsPage; children?: Renderable }) {
  return (
    <div class="grid gap-6">
      <div class="grid gap-1">
        <h1 class="title">Settings</h1>
        <p class="description">Manage your profile and account settings</p>
      </div>
      <nav aria-label="Settings" class="seg">
        <NavLink href={route('profile.edit', undefined, false)} current={current === 'profile.edit' && 'page'}>
          Profile
        </NavLink>
        <NavLink href={route('password.edit', undefined, false)} current={current === 'password.edit' && 'page'}>
          Password
        </NavLink>
        <NavLink href={route('two-factor.show', undefined, false)} current={current === 'two-factor.show' && 'page'}>
          Two-factor
        </NavLink>
        <NavLink href={route('appearance.edit', undefined, false)} current={current === 'appearance.edit' && 'page'}>
          Appearance
        </NavLink>
      </nav>
      {children}
    </div>
  )
}
