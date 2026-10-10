import { Component, inject, input } from '@angular/core'
import { Title } from '@angular/platform-browser'
import { Link, route, useForm, usePage } from '@orieljs/inertia-angular'
import { DeleteUser } from '@/components/DeleteUser.component'
import { InputError } from '@/components/InputError.component'
import { AppLayout } from '@/layouts/AppLayout.component'
import { SettingsLayout } from '@/layouts/SettingsLayout.component'

interface ProfileForm {
  name: string
  email: string
}

@Component({
  selector: 'profile-page',
  imports: [DeleteUser, InputError, Link],
  host: { class: 'contents' },
  template: `
    <section class="card grid gap-5">
      <div class="grid gap-2">
        <h2 class="text-subheading font-semibold">Profile information</h2>
        <p class="text-dim">Update your name and email address</p>
      </div>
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
            autocomplete="username"
            placeholder="Email address"
            required
            [value]="form.data.email"
            (input)="form.setData('email', emailInput.value)"
            [attr.aria-invalid]="form.errors.email ? 'true' : null"
            [attr.aria-describedby]="form.errors.email ? 'email-error' : null"
          />
          <input-error [id]="'email-error'" [message]="form.errors.email" />
        </div>
        @if (mustVerifyEmail() && page().props.auth.user?.email_verified_at === null) {
          <p class="text-ash">
            Your email address is unverified.
            <button oLink [href]="route('verification.send')" method="post" class="link">Click here to re-send the verification email.</button>
          </p>
          <p role="status" class="status">{{ status() === 'verification-link-sent' ? 'A new verification link has been sent to your email address.' : '' }}</p>
        }
        <div class="flex items-center gap-5">
          <button type="submit" class="btn" [disabled]="form.processing">Save</button>
          <p role="status" class="status">{{ form.recentlySuccessful ? 'Saved' : '' }}</p>
        </div>
      </form>
    </section>
    <delete-user />
  `,
})
export default class Profile {
  static layout = [AppLayout, SettingsLayout]

  readonly mustVerifyEmail = input.required<boolean>()
  readonly status = input<string>()

  protected readonly page = usePage<'Settings/Profile'>()
  protected readonly form = useForm<ProfileForm>({
    name: this.page().props.auth.user?.name ?? '',
    email: this.page().props.auth.user?.email ?? '',
  })
  protected readonly route = route

  constructor() {
    inject(Title).setTitle('Profile settings')
  }

  protected submit(event: SubmitEvent): void {
    event.preventDefault()
    this.form.patch(route('profile.update'), { preserveScroll: true })
  }
}
