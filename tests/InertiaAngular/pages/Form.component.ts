import { ChangeDetectionStrategy, Component } from '@angular/core'
import { useForm } from '@orieljs/inertia-angular'
import { url } from './url'

@Component({
  selector: 'conformance-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main data-page="Conformance/Form">
      <input #title name="title" [value]="form.data.title" (input)="form.setData('title', title.value)" />
      <span data-testid="error-title">{{ form.errors.title ?? '' }}</span>
      <span data-testid="processing">{{ form.processing ? 'busy' : 'idle' }}</span>
      <button data-testid="submit" (click)="form.post(url('form.store'))">Save</button>
    </main>
  `,
})
export default class FormComponent {
  protected readonly form = useForm({ title: '' })
  protected readonly url = url
}
