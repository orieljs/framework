import { isCurrentRoute, route } from '@orieljs/inertia-react'
import type { ReactNode } from 'react'
import NavLink from '@/components/NavLink'

/** The settings pages, inside AppLayout: the heading, the Profile and Password tabs, then the page's sections. */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-8">
      <div className="grid gap-2">
        <h1 className="text-heading font-semibold">Settings</h1>
        <p className="text-dim">Manage your profile and account settings</p>
      </div>
      <nav aria-label="Settings" className="flex gap-5">
        <NavLink href={route('profile.edit')} current={isCurrentRoute('profile.edit') && 'page'}>
          Profile
        </NavLink>
        <NavLink href={route('password.edit')} current={isCurrentRoute('password.edit') && 'page'}>
          Password
        </NavLink>
      </nav>
      <div className="grid gap-8">{children}</div>
    </div>
  )
}
