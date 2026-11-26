import { route } from '@orieljs/inertia-solid'
import type { JSX } from 'solid-js'
import NavLink from '@/components/NavLink'

/**
 * The settings pages, inside AppLayout (`Page.layout = [AppLayout, SettingsLayout]`): the heading, the Profile,
 * Password, Two-factor and Appearance tabs, then the sections.
 */
export default function SettingsLayout(props: { children?: JSX.Element }) {
  return (
    <>
      <div class="grid gap-1">
        <h1 class="title">Settings</h1>
        <p class="description">Manage your profile and account settings</p>
      </div>
      <nav aria-label="Settings" class="seg">
        <NavLink href={route('profile.edit')} routes={['profile.edit']}>
          Profile
        </NavLink>
        <NavLink href={route('password.edit')} routes={['password.edit']}>
          Password
        </NavLink>
        <NavLink href={route('two-factor.show')} routes={['two-factor.show']}>
          Two-factor
        </NavLink>
        <NavLink href={route('appearance.edit')} routes={['appearance.edit']}>
          Appearance
        </NavLink>
      </nav>
      {props.children}
    </>
  )
}
