import { isCurrentRoute, route } from '@orieljs/inertia-react'
import Icon from '@/components/Icon'
import NavLink from '@/components/NavLink'

/** The app's navigation, in the sidebar and in the phone's menu: Dashboard and Settings, then the Oriel links. */
export default function SidebarNav() {
  return (
    <>
      <nav aria-label="Main" className="side-nav">
        <NavLink className="nav-link" href={route('dashboard')} current={isCurrentRoute('dashboard') && 'page'}>
          <Icon name="dashboard" />
          Dashboard
        </NavLink>
        <NavLink className="nav-link" href={route('profile.edit')} current={isCurrentRoute('profile.edit', 'password.edit', 'two-factor.show', 'appearance.edit') && 'true'}>
          <Icon name="settings" />
          Settings
        </NavLink>
      </nav>
      <nav aria-label="Resources" className="side-nav-end">
        <a className="nav-link" href="https://orieljs.vercel.app/docs">
          <Icon name="docs" />
          Documentation
        </a>
        <a className="nav-link" href="https://www.npmjs.com/package/@orieljs/framework">
          <Icon name="repository" />
          Repository
        </a>
      </nav>
    </>
  )
}
