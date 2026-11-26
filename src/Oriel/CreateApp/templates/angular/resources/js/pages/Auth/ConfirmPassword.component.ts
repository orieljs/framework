import { afterNextRender, Component, type ElementRef, inject, viewChild } from '@angular/core'
import { route, useForm } from '@orieljs/inertia-angular'
import { InputError } from '@/components/InputError.component'
import { AuthLayout } from '@/layouts/AuthLayout.component'
import { PageTitleService } from '@/services/page-title.service'

@Component({
  selector: 'confirm-password-page',
  imports: [AuthLayout, InputError],
  host: { class: 'contents' },
  template: `
    <auth-layout [title]="'Confirm your password'" [description]="'This is a secure area of the application. Please confirm your password before continuing.'">
      <form class="grid gap-5" (submit)="submit($event)">
        <div class="field">
          <label class="label" for="password">Password</label>
          <input
            #passwordInput
            class="input"
            id="password"
            name="password"
            type="password"
            autocomplete="current-password"
            placeholder="Password"
            required
            autofocus
            [value]="form.data.password"
            (input)="form.setData('password', passwordInput.value)"
            [attr.aria-invalid]="form.errors.password ? 'true' : null"
            [attr.aria-describedby]="form.errors.password ? 'password-error' : null"
          />
          <input-error [id]="'password-error'" [message]="form.errors.password" />
        </div>
        <button type="submit" class="btn w-full" [disabled]="form.processing">Confirm password</button>
      </form>
    </auth-layout>
  `,
})
export default class ConfirmPassword {
  protected readonly form = useForm({ password: '' })

  private readonly passwordInput = viewChild.required<ElementRef<HTMLInputElement>>('passwordInput')

  constructor() {
    inject(PageTitleService).set('Confirm password')
    // autofocus applies on a document load only: focus the field after a visit from another page too.
    afterNextRender(() => this.passwordInput().nativeElement.focus())
  }

  protected submit(event: SubmitEvent): void {
    event.preventDefault()
    this.form.post(route('password.confirm.store'), { onFinish: () => this.form.reset('password') })
  }
}
