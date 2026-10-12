import { afterNextRender, Component, type ElementRef, inject, input, viewChild } from '@angular/core'
import { route, useForm } from '@orieljs/inertia-angular'
import { InputError } from '@/components/InputError.component'
import { AuthLayout } from '@/layouts/AuthLayout.component'
import { PageTitleService } from '@/services/page-title.service'

interface ResetPasswordForm {
  password: string
  password_confirmation: string
}

@Component({
  selector: 'reset-password-page',
  imports: [AuthLayout, InputError],
  host: { class: 'contents' },
  template: `
    <auth-layout [title]="'Reset password'" [description]="'Please enter your new password below'">
      <form class="grid gap-5" (submit)="submit($event)">
        <div class="field">
          <label class="label" for="email">Email</label>
          <input
            class="input"
            id="email"
            name="email"
            type="email"
            autocomplete="email"
            readonly
            [value]="email()"
            [attr.aria-invalid]="form.errors.email ? 'true' : null"
            [attr.aria-describedby]="form.errors.email ? 'email-error' : null"
          />
          <input-error [id]="'email-error'" [message]="form.errors.email" />
        </div>
        <div class="field">
          <label class="label" for="password">Password</label>
          <input
            #passwordInput
            class="input"
            id="password"
            name="password"
            type="password"
            autocomplete="new-password"
            placeholder="Password"
            autofocus
            [value]="form.data.password"
            (input)="form.setData('password', passwordInput.value)"
            [attr.aria-invalid]="form.errors.password ? 'true' : null"
            [attr.aria-describedby]="form.errors.password ? 'password-error' : null"
          />
          <input-error [id]="'password-error'" [message]="form.errors.password" />
        </div>
        <div class="field">
          <label class="label" for="password_confirmation">Confirm password</label>
          <input
            #confirmationInput
            class="input"
            id="password_confirmation"
            name="password_confirmation"
            type="password"
            autocomplete="new-password"
            placeholder="Confirm password"
            [value]="form.data.password_confirmation"
            (input)="form.setData('password_confirmation', confirmationInput.value)"
            [attr.aria-invalid]="form.errors.password_confirmation ? 'true' : null"
            [attr.aria-describedby]="form.errors.password_confirmation ? 'password_confirmation-error' : null"
          />
          <input-error [id]="'password_confirmation-error'" [message]="form.errors.password_confirmation" />
        </div>
        <button type="submit" class="btn w-full" [disabled]="form.processing">Reset password</button>
      </form>
    </auth-layout>
  `,
})
export default class ResetPassword {
  readonly email = input.required<string>()
  readonly token = input.required<string>()

  protected readonly form = useForm<ResetPasswordForm>({ password: '', password_confirmation: '' })

  private readonly passwordInput = viewChild.required<ElementRef<HTMLInputElement>>('passwordInput')

  constructor() {
    inject(PageTitleService).set('Reset password')
    // autofocus applies on a document load only: focus the field after a visit from another page too.
    afterNextRender(() => this.passwordInput().nativeElement.focus())
  }

  protected submit(event: SubmitEvent): void {
    event.preventDefault()
    // The token and the email come from the reset link (this page's props), so they go in at submit time.
    this.form.transform((data) => ({ ...data, token: this.token(), email: this.email() }))
    this.form.post(route('password.store'), { onFinish: () => this.form.reset('password', 'password_confirmation') })
  }
}
