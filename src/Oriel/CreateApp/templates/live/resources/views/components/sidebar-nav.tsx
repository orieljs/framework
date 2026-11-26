import { request, route } from '@orieljs/framework'
import Icon from './icon'
import NavLink from './nav-link'

/** The app's navigation, in the sidebar and in the phone's menu: Dashboard and Settings, then the Oriel links. */
export default function SidebarNav() {
  return (
    <>
      <nav aria-label="Main" class="side-nav">
        <NavLink class="nav-link" href={route('dashboard', undefined, false)} current={request().routeIs('dashboard') && 'page'}>
          <Icon name="dashboard" />
          Dashboard
        </NavLink>
        <NavLink
          class="nav-link"
          href={route('profile.edit', undefined, false)}
          current={request().routeIs('profile.edit', 'password.edit', 'two-factor.show', 'appearance.edit') && 'true'}
        >
          <Icon name="settings" />
          Settings
        </NavLink>
      </nav>
      <nav aria-label="Resources" class="side-nav-end">
        <a class="nav-link" href="https://orieljs.vercel.app/docs">
          <Icon name="docs" />
          Documentation
        </a>
        <a class="nav-link" href="https://www.npmjs.com/package/@orieljs/framework">
          <Icon name="repository" />
          Repository
        </a>
      </nav>
    </>
  )
}
