import { Link, route, usePage } from '@orieljs/inertia-react'
import Icon from '@/components/Icon'
import { firstName, initials } from '@/names'

/** The top bar's user menu, a <details> disclosure: the avatar and first name; Profile, Settings and Log out. */
export default function UserMenu() {
  const user = usePage().props.auth.user
  if (user === null) return null

  return (
    <details className="menu" data-menu="user">
      <summary className="menu-button">
        <span className="avatar" aria-hidden="true">
          {initials(user.name)}
        </span>
        <span className="max-sm:sr-only">{firstName(user.name)}</span>
        <Icon name="chevron" />
      </summary>
      <div className="menu-panel">
        <div className="menu-who">
          <span className="avatar" aria-hidden="true">
            {initials(user.name)}
          </span>
          <div className="min-w-0">
            <span className="font-medium">{user.name}</span>
            <span className="text-small text-muted">{user.email}</span>
          </div>
        </div>
        <Link className="menu-item" href={route('profile.edit')}>
          <Icon name="user" />
          Profile
        </Link>
        <Link className="menu-item" href="/settings">
          <Icon name="settings" />
          Settings
        </Link>
        <Link className="menu-item" href={route('logout')} method="post" as="button">
          <Icon name="logout" />
          Log out
        </Link>
      </div>
    </details>
  )
}
