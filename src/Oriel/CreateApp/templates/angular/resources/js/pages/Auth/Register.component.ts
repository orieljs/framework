import { afterNextRender, Component, type ElementRef, inject, viewChild } from '@angular/core'
import { Link, route, useForm } from '@orieljs/inertia-angular'
import { InputError } from '@/components/InputError.component'
import { AuthLayout } from '@/layouts/AuthLayout.component'
import { PageTitleService } from '@/services/page-title.service'

interface RegisterForm {
  name: string
  email: string
  password: string
  password_confirmation: string
}

@Component({
  selector: 'register-page',
  imports: [AuthLayout, InputError, Link],
  host: { class: 'contents' },
  template: `
    <auth-layout [title]="'Create an account'" [description]="'Enter your details below to create your account'">
      <form class="grid gap-5" (submit)="submit($event)">
        <div class="field">
          <label class="label" for="name">Name</label>
          <input
            #nameInput
            class="input"
            id="name"
            name="name"
            type="text"
            autocomplete="name"
            placeholder="Full name"
            required
            autofocus
            [disabled]="form.processing"
            [value]="form.data.name"
            (input)="form.setData('name', nameInput.value)"
            [attr.aria-invalid]="form.errors.name ? 'true' : null"
            [attr.aria-describedby]="form.errors.name ? 'name-error' : null"
          />
          <input-error [id]="'name-error'" [message]="form.errors.name" />
        </div>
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
            [disabled]="form.processing"
            [value]="form.data.email"
            (input)="form.setData('email', emailInput.value)"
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
            required
            [disabled]="form.processing"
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
            required
            [disabled]="form.processing"
            [value]="form.data.password_confirmation"
            (input)="form.setData('password_confirmation', confirmationInput.value)"
            [attr.aria-invalid]="form.errors.password_confirmation ? 'true' : null"
            [attr.aria-describedby]="form.errors.password_confirmation ? 'password_confirmation-error' : null"
          />
          <input-error [id]="'password_confirmation-error'" [message]="form.errors.password_confirmation" />
        </div>
        <button type="submit" class="btn w-full" [disabled]="form.processing">Create account</button>
        <p class="text-center text-sm text-muted">Already registered? <a oLink class="link" [href]="route('login')">Log in</a></p>
      </form>
    </auth-layout>
  `,
})
export default class Register {
  protected readonly form = useForm<RegisterForm>({ name: '', email: '', password: '', password_confirmation: '' })
  protected readonly route = route

  private readonly nameInput = viewChild.required<ElementRef<HTMLInputElement>>('nameInput')

  constructor() {
    inject(PageTitleService).set('Register')
    // autofocus applies on a document load only: focus the field after a visit from another page too.
    afterNextRender(() => this.nameInput().nativeElement.focus())
  }

  protected submit(event: SubmitEvent): void {
    event.preventDefault()
    this.form.post(route('register'), { onFinish: () => this.form.reset('password', 'password_confirmation') })
  }
}
