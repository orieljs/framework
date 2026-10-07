import { route } from '@orieljs/inertia-solid'
import type { JSX } from 'solid-js'
import NavLink from '../components/NavLink'

/** The settings pages' heading and tabs, inside AppLayout (`Page.layout = [AppLayout, SettingsLayout]`). */
export default function SettingsLayout(props: { children?: JSX.Element }) {
  return (
    <div class="grid gap-8">
      <div class="grid gap-2">
        <h1 class="text-heading font-semibold">Settings</h1>
        <p class="text-dim">Manage your profile and account settings</p>
      </div>
      <nav aria-label="Settings" class="flex gap-5">
        <NavLink href={route('profile.edit')} routes={['profile.edit']}>
          Profile
        </NavLink>
        <NavLink href={route('password.edit')} routes={['password.edit']}>
          Password
        </NavLink>
      </nav>
      <div class="grid gap-8">{props.children}</div>
    </div>
  )
}
