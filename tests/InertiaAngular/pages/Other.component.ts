import { ChangeDetectionStrategy, Component, input } from '@angular/core'
import { Link } from '@orieljs/inertia-angular'
import { url } from './url'

@Component({
  selector: 'conformance-other',
  imports: [Link],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main data-page="Conformance/Other">
      <span data-testid="title">{{ title() }}</span>
      <span data-testid="user">{{ auth().user.name }}</span>
      <a oLink data-testid="link-home" [href]="url('home')">Home</a>
    </main>
  `,
})
export default class OtherComponent {
  readonly title = input.required<string>()
  readonly auth = input.required<{ user: { name: string } }>()
  protected readonly url = url
}
