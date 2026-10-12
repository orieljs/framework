import { afterNextRender, Component, type ElementRef, inject, input, viewChild } from '@angular/core'
import { Link, route, useForm } from '@orieljs/inertia-angular'
import { InputError } from '@/components/InputError.component'
import { AuthLayout } from '@/layouts/AuthLayout.component'
import { PageTitleService } from '@/services/page-title.service'

interface LoginForm {
  email: string
  password: string
  remember: boolean
}

@Component({
  selector: 'login-page',
  imports: [AuthLayout, InputError, Link],
  host: { class: 'contents' },
  template: `
    <auth-layout [title]="'Log in to your account'" [description]="'Enter your email and password below to log in'" [status]="status()">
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
            required
            autofocus
            [value]="form.data.email"
            (input)="form.setData('email', emailInput.value)"
            [attr.aria-invalid]="form.errors.email ? 'true' : null"
            [attr.aria-describedby]="form.errors.email ? 'email-error' : null"
          />
          <input-error [id]="'email-error'" [message]="form.errors.email" />
        </div>
        <div class="field">
          <div class="flex items-center">
            <label class="label" for="password">Password</label>
            @if (canResetPassword()) {
              <a oLink class="link ml-auto" [href]="route('password.request')">Forgot password?</a>
            }
          </div>
          <input
            #passwordInput
            class="input"
            id="password"
            name="password"
            type="password"
            autocomplete="current-password"
            placeholder="Password"
            required
            [value]="form.data.password"
            (input)="form.setData('password', passwordInput.value)"
            [attr.aria-invalid]="form.errors.password ? 'true' : null"
            [attr.aria-describedby]="form.errors.password ? 'password-error' : null"
          />
          <input-error [id]="'password-error'" [message]="form.errors.password" />
        </div>
        <div class="flex items-center gap-2.5">
          <input
            #rememberInput
            id="remember"
            name="remember"
            type="checkbox"
            class="checkbox"
            [checked]="form.data.remember"
            (change)="form.setData('remember', rememberInput.checked)"
          />
          <label class="text-sm text-body" for="remember">Remember me</label>
        </div>
        <button type="submit" class="btn w-full" [disabled]="form.processing">Log in</button>
        <p class="text-center text-sm text-muted">New here? <a oLink class="link" [href]="route('register')">Create an account</a></p>
      </form>
    </auth-layout>
  `,
})
export default class Login {
  readonly status = input<string>()
  readonly canResetPassword = input.required<boolean>()

  protected readonly form = useForm<LoginForm>({ email: '', password: '', remember: false })
  protected readonly route = route

  private readonly emailInput = viewChild.required<ElementRef<HTMLInputElement>>('emailInput')

  constructor() {
    inject(PageTitleService).set('Log in')
    // autofocus applies on a document load only: focus the field after a visit from another page too.
    afterNextRender(() => this.emailInput().nativeElement.focus())
  }

  protected submit(event: SubmitEvent): void {
    event.preventDefault()
    this.form.post(route('login'), { onFinish: () => this.form.reset('password') })
  }
}
