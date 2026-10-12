import { afterNextRender, Component, type ElementRef, inject, input, viewChild } from '@angular/core'
import { Link, route, useForm } from '@orieljs/inertia-angular'
import { InputError } from '@/components/InputError.component'
import { AuthLayout } from '@/layouts/AuthLayout.component'
import { PageTitleService } from '@/services/page-title.service'

interface ForgotPasswordForm {
  email: string
}

@Component({
  selector: 'forgot-password-page',
  imports: [AuthLayout, InputError, Link],
  host: { class: 'contents' },
  template: `
    <auth-layout [title]="'Forgot password'" [description]="'Enter your email to receive a password reset link'" [status]="status()">
      <form class="grid gap-5" (submit)="submit($event)">
        <div class="field">
          <label class="label" for="email">Email address</label>
          <input
            #emailInput
            class="input"
            id="email"
            name="email"
            type="email"
            autocomplete="email"
            placeholder="email@example.com"
            autofocus
            [value]="form.data.email"
            (input)="form.setData('email', emailInput.value)"
            [attr.aria-invalid]="form.errors.email ? 'true' : null"
            [attr.aria-describedby]="form.errors.email ? 'email-error' : null"
          />
          <input-error [id]="'email-error'" [message]="form.errors.email" />
        </div>
        <button type="submit" class="btn w-full" [disabled]="form.processing">Email password reset link</button>
        <p class="text-center text-sm text-muted">Or, return to <a oLink class="link" [href]="route('login')">log in</a></p>
      </form>
    </auth-layout>
  `,
})
export default class ForgotPassword {
  readonly status = input<string>()

  protected readonly form = useForm<ForgotPasswordForm>({ email: '' })
  protected readonly route = route

  private readonly emailInput = viewChild.required<ElementRef<HTMLInputElement>>('emailInput')

  constructor() {
    inject(PageTitleService).set('Forgot password')
    // autofocus applies on a document load only: focus the field after a visit from another page too.
    afterNextRender(() => this.emailInput().nativeElement.focus())
  }

  protected submit(event: SubmitEvent): void {
    event.preventDefault()
    this.form.post(route('password.email'))
  }
}
