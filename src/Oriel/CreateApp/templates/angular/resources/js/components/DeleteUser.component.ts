import { Component, type ElementRef, viewChild } from '@angular/core'
import { route, useForm } from '@orieljs/inertia-angular'
import { InputError } from '@/components/InputError.component'

interface DeleteUserForm {
  password: string
}

/** The profile page's last section: deleting the account, confirmed with the current password. */
@Component({
  selector: 'delete-user',
  imports: [InputError],
  host: { class: 'contents' },
  template: `
    <section class="card card-danger section">
      <div class="grid content-start gap-1">
        <h2 class="section-title">Delete account</h2>
        <p class="description">Delete your account and all of its resources</p>
      </div>
      <form class="form" (submit)="submit($event)">
        <p class="text-sm text-body">Please proceed with caution, this cannot be undone.</p>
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
            [value]="form.data.password"
            (input)="form.setData('password', passwordInput.value)"
            [attr.aria-invalid]="form.errors.password ? 'true' : null"
            [attr.aria-describedby]="form.errors.password ? 'password-error' : null"
          />
          <input-error [id]="'password-error'" [message]="form.errors.password" />
        </div>
        <div>
          <button type="submit" class="btn btn-danger" [disabled]="form.processing">Delete account</button>
        </div>
      </form>
    </section>
  `,
})
export class DeleteUser {
  protected readonly form = useForm<DeleteUserForm>({ password: '' })
  private readonly passwordInput = viewChild.required<ElementRef<HTMLInputElement>>('passwordInput')

  protected submit(event: SubmitEvent): void {
    event.preventDefault()
    this.form.delete(route('profile.destroy'), {
      preserveScroll: true,
      onError: () => this.passwordInput().nativeElement.focus(),
      onFinish: () => this.form.reset(),
    })
  }
}
