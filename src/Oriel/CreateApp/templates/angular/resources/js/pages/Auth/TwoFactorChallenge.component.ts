import { afterNextRender, Component, type ElementRef, inject, Injector, signal, viewChild } from '@angular/core'
import { route, useForm, usePage } from '@orieljs/inertia-angular'
import { InputError } from '@/components/InputError.component'
import { AuthLayout } from '@/layouts/AuthLayout.component'
import { PageTitleService } from '@/services/page-title.service'

interface ChallengeForm {
  code: string
  recovery_code: string
}

@Component({
  selector: 'two-factor-challenge-page',
  imports: [AuthLayout, InputError],
  host: { class: 'contents' },
  template: `
    <auth-layout
      [title]="recovery() ? 'Recovery code' : 'Authentication code'"
      [description]="
        recovery()
          ? 'Please confirm access to your account by entering one of your emergency recovery codes.'
          : 'Enter the authentication code provided by your authenticator application.'
      "
    >
      <form class="grid gap-5" (submit)="submit($event)">
        @if (recovery()) {
          <div class="field">
            <label class="label" for="recovery_code">Recovery code</label>
            <input
              #codeInput
              class="input"
              id="recovery_code"
              name="recovery_code"
              autocomplete="off"
              required
              autofocus
              [value]="form.data.recovery_code"
              (input)="form.setData('recovery_code', codeInput.value)"
              [attr.aria-invalid]="form.errors.recovery_code ? 'true' : null"
              [attr.aria-describedby]="form.errors.recovery_code ? 'recovery_code-error' : null"
            />
            <input-error [id]="'recovery_code-error'" [message]="form.errors.recovery_code" />
          </div>
        } @else {
          <div class="field">
            <label class="label" for="code">Code</label>
            <input
              #codeInput
              class="input"
              id="code"
              name="code"
              inputmode="numeric"
              autocomplete="one-time-code"
              required
              autofocus
              [value]="form.data.code"
              (input)="form.setData('code', codeInput.value)"
              [attr.aria-invalid]="form.errors.code ? 'true' : null"
              [attr.aria-describedby]="form.errors.code ? 'code-error' : null"
            />
            <input-error [id]="'code-error'" [message]="form.errors.code" />
          </div>
        }
        <button type="submit" class="btn w-full" [disabled]="form.processing">Continue</button>
        <button type="button" class="btn btn-ghost mx-auto" (click)="toggle()">
          {{ recovery() ? 'Use an authentication code' : 'Use a recovery code' }}
        </button>
      </form>
    </auth-layout>
  `,
})
export default class TwoFactorChallenge {
  private readonly page = usePage()
  // A wrong recovery code comes back to the recovery code field.
  protected readonly recovery = signal(this.page().props.errors['recovery_code'] !== undefined)
  protected readonly form = useForm<ChallengeForm>({ code: '', recovery_code: '' })

  private readonly codeInput = viewChild<ElementRef<HTMLInputElement>>('codeInput')
  private readonly injector = inject(Injector)

  constructor() {
    inject(PageTitleService).set('Two-factor authentication')
    // autofocus applies on a document load only: focus the field after a visit from another page too.
    afterNextRender(() => this.codeInput()?.nativeElement.focus())
  }

  protected submit(event: SubmitEvent): void {
    event.preventDefault()
    this.form.post(route('two-factor.login.store'), { onFinish: () => this.form.reset() })
  }

  protected toggle(): void {
    this.recovery.update((recovery) => !recovery)
    this.form.clearErrors()
    this.form.reset()
    // The other field replaces this one on the next render: focus it then.
    afterNextRender(() => this.codeInput()?.nativeElement.focus(), { injector: this.injector })
  }
}
