import { ChangeDetectionStrategy, Component, input } from '@angular/core'
import { Deferred } from '@orieljs/inertia-angular'

@Component({
  selector: 'conformance-deferred',
  imports: [Deferred],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main data-page="Conformance/Deferred">
      <span data-testid="slow" *oDeferred="'slow'; fallback: loading">{{ slow() }}</span>
      <ng-template #loading><span data-testid="slow">loading</span></ng-template>
    </main>
  `,
})
export default class DeferredComponent {
  readonly slow = input<string>()
}
