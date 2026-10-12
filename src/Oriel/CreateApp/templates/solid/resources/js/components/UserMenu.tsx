import { Link, route, usePage } from '@orieljs/inertia-solid'
import { Show } from 'solid-js'
import Icon from '@/components/Icon'
import { firstName, initials } from '@/names'

/** The top bar's user menu, a <details> disclosure: the avatar and first name; Profile, Settings and Log out. */
export default function UserMenu() {
  const page = usePage()

  return (
    <Show when={page.props.auth.user}>
      {(user) => (
        <details class="menu" data-menu="user">
          <summary class="menu-button">
            <span class="avatar" aria-hidden="true">
              {initials(user().name)}
            </span>
            <span class="max-sm:sr-only">{firstName(user().name)}</span>
            <Icon name="chevron" />
          </summary>
          <div class="menu-panel">
            <div class="menu-who">
              <span class="avatar" aria-hidden="true">
                {initials(user().name)}
              </span>
              <div class="min-w-0">
                <span class="font-medium">{user().name}</span>
                <span class="text-small text-muted">{user().email}</span>
              </div>
            </div>
            <Link class="menu-item" href={route('profile.edit')}>
              <Icon name="user" />
              Profile
            </Link>
            <Link class="menu-item" href="/settings">
              <Icon name="settings" />
              Settings
            </Link>
            <Link class="menu-item" href={route('logout')} method="post" as="button">
              <Icon name="logout" />
              Log out
            </Link>
          </div>
        </details>
      )}
    </Show>
  )
}
