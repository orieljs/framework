import { Component, inject, input } from '@angular/core'
import { Title } from '@angular/platform-browser'
import { Link, route, useForm } from '@orieljs/inertia-angular'
import { InputError } from '@/components/InputError.component'
import { AuthLayout } from '@/layouts/AuthLayout.component'

interface ForgotPasswordForm {
  email: string
}

@Component({
  selector: 'forgot-password-page',
  imports: [AuthLayout, InputError, Link],
  host: { class: 'contents' },
  template: `
    <auth-layout [title]="'Forgot password'" [description]="'Enter your email to receive a password reset link'">
      @if (status()) {
        <p role="status" class="status">{{ status() }}</p>
      }
      <form class="card grid gap-5" (submit)="submit($event)">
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
          />
          <input-error [message]="form.errors.email" />
        </div>
        <button type="submit" class="btn w-full" [disabled]="form.processing">Email password reset link</button>
        <p class="text-center text-dim">Or, return to <a oLink class="link" [href]="route('login')">log in</a></p>
      </form>
    </auth-layout>
  `,
})
export default class ForgotPassword {
  readonly status = input<string>()

  protected readonly form = useForm<ForgotPasswordForm>({ email: '' })
  protected readonly route = route

  constructor() {
    inject(Title).setTitle('Forgot password')
  }

  protected submit(event: SubmitEvent): void {
    event.preventDefault()
    this.form.post(route('password.email'))
  }
}
