import { Live, request, route } from '@orieljs/framework'
import Logout from '../../../app/Live/Actions/Logout'
import type { User } from '../../../app/Models/User'
import { firstName, initials } from '../../js/names'
import Icon from './icon'

/**
 * The top bar's user menu, a <details> disclosure: the avatar and first name; Profile, Settings and Log out. The name's
 * parts and the email carry data-user attributes, so resources/js/app.ts shows new ones when the profile is saved.
 */
export default async function UserMenu() {
  const user = await request().user<User>()
  if (user === undefined) return null

  return (
    <details class="menu" data-menu="user">
      <summary class="menu-button">
        <span class="avatar" aria-hidden="true" data-user="initials">
          {initials(user.name)}
        </span>
        <span class="max-sm:sr-only" data-user="first-name">
          {firstName(user.name)}
        </span>
        <Icon name="chevron" />
      </summary>
      <div class="menu-panel">
        <div class="menu-who">
          <span class="avatar" aria-hidden="true" data-user="initials">
            {initials(user.name)}
          </span>
          <div class="min-w-0">
            <span class="font-medium" data-user="name">
              {user.name}
            </span>
            <span class="text-small text-muted" data-user="email">
              {user.email}
            </span>
          </div>
        </div>
        <a class="menu-item" href={route('profile.edit', undefined, false)} o:navigate>
          <Icon name="user" />
          Profile
        </a>
        <a class="menu-item" href="/settings" o:navigate>
          <Icon name="settings" />
          Settings
        </a>
        <Live component={Logout} />
      </div>
    </details>
  )
}
