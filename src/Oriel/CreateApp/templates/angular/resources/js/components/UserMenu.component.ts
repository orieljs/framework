import { Component } from '@angular/core'
import { Link, route, usePage } from '@orieljs/inertia-angular'
import { Icon } from '@/components/Icon.component'
import { firstName, initials } from '@/names'

/** The top bar's user menu, a <details> disclosure: the avatar and first name; Profile, Settings and Log out. */
@Component({
  selector: 'user-menu',
  imports: [Icon, Link],
  host: { class: 'contents' },
  template: `
    @if (page().props.auth.user; as user) {
      <details class="menu" data-menu="user">
        <summary class="menu-button">
          <span class="avatar" aria-hidden="true">{{ initials(user.name) }}</span>
          <span class="max-sm:sr-only">{{ firstName(user.name) }}</span>
          <svg icon="chevron"></svg>
        </summary>
        <div class="menu-panel">
          <div class="menu-who">
            <span class="avatar" aria-hidden="true">{{ initials(user.name) }}</span>
            <div class="min-w-0">
              <span class="font-medium">{{ user.name }}</span>
              <span class="text-small text-muted">{{ user.email }}</span>
            </div>
          </div>
          <a oLink class="menu-item" [href]="route('profile.edit')"><svg icon="user"></svg>Profile</a>
          <a oLink class="menu-item" href="/settings"><svg icon="settings"></svg>Settings</a>
          <button oLink class="menu-item" [href]="route('logout')" method="post"><svg icon="logout"></svg>Log out</button>
        </div>
      </details>
    }
  `,
})
export class UserMenu {
  protected readonly page = usePage()
  protected readonly route = route
  protected readonly firstName = firstName
  protected readonly initials = initials
}
