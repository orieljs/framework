import { isCurrentRoute, route } from '@orieljs/inertia-react'
import type { ReactNode } from 'react'
import NavLink from '@/components/NavLink'

/** The settings pages, inside AppLayout: the heading, the Profile, Password, Two-factor and Appearance tabs, then the sections. */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="grid gap-1">
        <h1 className="title">Settings</h1>
        <p className="description">Manage your profile and account settings</p>
      </div>
      <nav aria-label="Settings" className="seg">
        <NavLink href={route('profile.edit')} current={isCurrentRoute('profile.edit') && 'page'}>
          Profile
        </NavLink>
        <NavLink href={route('password.edit')} current={isCurrentRoute('password.edit') && 'page'}>
          Password
        </NavLink>
        <NavLink href={route('two-factor.show')} current={isCurrentRoute('two-factor.show') && 'page'}>
          Two-factor
        </NavLink>
        <NavLink href={route('appearance.edit')} current={isCurrentRoute('appearance.edit') && 'page'}>
          Appearance
        </NavLink>
      </nav>
      {children}
    </>
  )
}
