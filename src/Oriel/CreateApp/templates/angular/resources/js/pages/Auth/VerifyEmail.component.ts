import { Component, inject, input } from '@angular/core'
import { Link, route, useForm } from '@orieljs/inertia-angular'
import { AuthLayout } from '@/layouts/AuthLayout.component'
import { PageTitleService } from '@/services/page-title.service'

@Component({
  selector: 'verify-email-page',
  imports: [AuthLayout, Link],
  host: { class: 'contents' },
  template: `
    <auth-layout
      [title]="'Verify email'"
      [description]="'Please verify your email address by clicking on the link we just emailed to you.'"
      [status]="status() === 'verification-link-sent' ? 'A new verification link has been sent to the email address you provided during registration.' : undefined"
    >
      <form class="grid gap-5" (submit)="submit($event)">
        <button type="submit" class="btn w-full" [disabled]="form.processing">Resend verification email</button>
      </form>
      <button oLink [href]="route('logout')" method="post" class="btn btn-ghost mx-auto">Log out</button>
    </auth-layout>
  `,
})
export default class VerifyEmail {
  readonly status = input<string>()

  protected readonly form = useForm({})
  protected readonly route = route

  constructor() {
    inject(PageTitleService).set('Email verification')
  }

  protected submit(event: SubmitEvent): void {
    event.preventDefault()
    this.form.post(route('verification.send'))
  }
}
