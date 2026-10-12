import { Component, type ElementRef, inject, viewChild } from '@angular/core'
import { route, useForm } from '@orieljs/inertia-angular'
import { InputError } from '@/components/InputError.component'
import { AppLayout } from '@/layouts/AppLayout.component'
import { SettingsLayout } from '@/layouts/SettingsLayout.component'
import { PageTitleService } from '@/services/page-title.service'

interface PasswordForm {
  current_password: string
  password: string
  password_confirmation: string
}

@Component({
  selector: 'password-page',
  imports: [InputError],
  host: { class: 'contents' },
  template: `
    <section class="card section">
      <div class="grid content-start gap-1">
        <h2 class="section-title">Update password</h2>
        <p class="description">Ensure your account is using a long, random password to stay secure</p>
      </div>
      <form class="form" (submit)="submit($event)">
        <div class="field">
          <label class="label" for="current_password">Current password</label>
          <input
            #currentPasswordInput
            class="input"
            id="current_password"
            name="current_password"
            type="password"
            autocomplete="current-password"
            placeholder="Current password"
            [value]="form.data.current_password"
            (input)="form.setData('current_password', currentPasswordInput.value)"
            [attr.aria-invalid]="form.errors.current_password ? 'true' : null"
            [attr.aria-describedby]="form.errors.current_password ? 'current_password-error' : null"
          />
          <input-error [id]="'current_password-error'" [message]="form.errors.current_password" />
        </div>
        <div class="field">
          <label class="label" for="password">New password</label>
          <input
            #passwordInput
            class="input"
            id="password"
            name="password"
            type="password"
            autocomplete="new-password"
            placeholder="New password"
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
        <div class="flex items-center gap-4">
          <button type="submit" class="btn" [disabled]="form.processing">Save password</button>
          <p role="status" class="status">{{ form.recentlySuccessful ? 'Saved' : '' }}</p>
        </div>
      </form>
    </section>
  `,
})
export default class Password {
  static layout = [AppLayout, SettingsLayout]

  protected readonly form = useForm<PasswordForm>({ current_password: '', password: '', password_confirmation: '' })
  private readonly currentPasswordInput = viewChild.required<ElementRef<HTMLInputElement>>('currentPasswordInput')
  private readonly passwordInput = viewChild.required<ElementRef<HTMLInputElement>>('passwordInput')

  constructor() {
    inject(PageTitleService).set('Password settings')
  }

  protected submit(event: SubmitEvent): void {
    event.preventDefault()
    this.form.put(route('password.update'), {
      preserveScroll: true,
      onSuccess: () => this.form.reset(),
      onError: (errors) => {
        if (errors.password) {
          this.form.reset('password', 'password_confirmation')
          this.passwordInput().nativeElement.focus()
        }
        if (errors.current_password) {
          this.form.reset('current_password')
          this.currentPasswordInput().nativeElement.focus()
        }
      },
    })
  }
}
