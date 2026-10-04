import { ChangeDetectionStrategy, Component, input } from '@angular/core'
import { Link, usePage } from '@orieljs/inertia-angular'
import { url } from './url'

@Component({
  selector: 'conformance-home',
  imports: [Link],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main data-page="Conformance/Home">
      <span data-testid="counter">{{ counter() }}</span>
      <span data-testid="stable">{{ stable() }}</span>
      <span data-testid="user">{{ auth().user.name }}</span>
      <span data-testid="flash">{{ page().flash['saved'] ?? '' }}</span>
      <a oLink data-testid="link-other" [href]="url('other')">Other</a>
      <a oLink data-testid="reload-counter" [href]="url('home')" [only]="['counter']" preserveState>Reload</a>
      <a oLink data-testid="link-deferred" [href]="url('deferred')">Deferred</a>
      <button oLink data-testid="put-item" [href]="url('items.update', { item: 1 })" method="put">Update</button>
    </main>
  `,
})
export default class HomeComponent {
  readonly counter = input.required<number>()
  readonly stable = input.required<string>()
  readonly auth = input.required<{ user: { name: string } }>()
  protected readonly page = usePage()
  protected readonly url = url
}
