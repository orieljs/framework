import { ConfigRepository, UrlGenerator, type Notification } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'

/** What the default toMail() returns: Laravel's reset mail, as plain data (see the plan's notes). */
export interface ResetPasswordMail {
  subject: string
  lines: string[]
  actionText: string
  actionUrl: string
  outroLines: string[]
}

/** The user the notification is for (AuthenticatableModel provides this). */
export interface CanResetPassword {
  getEmailForPasswordReset(): string
}

let createUrlCallback: ((notifiable: CanResetPassword, token: string) => string) | undefined
let toMailCallback: ((notifiable: CanResetPassword, token: string) => unknown) | undefined

/** Laravel's ResetPassword notification (sent by the password broker). */
export class ResetPassword implements Notification {
  constructor(readonly token: string) {}

  /** Build the reset URL yourself (e.g. for a SPA front end). */
  static createUrlUsing(callback: ((notifiable: CanResetPassword, token: string) => string) | undefined): void {
    createUrlCallback = callback
  }

  /** Build the mail yourself (e.g. a MailMessage from the Notifications component). */
  static toMailUsing(callback: ((notifiable: CanResetPassword, token: string) => unknown) | undefined): void {
    toMailCallback = callback
  }

  via(): string[] {
    return ['mail']
  }

  toMail(notifiable: object): unknown {
    const user = notifiable as CanResetPassword
    if (toMailCallback !== undefined) return toMailCallback(user, this.token)
    const container = currentContainer()
    const config = container?.bound(ConfigRepository) ? container.make(ConfigRepository) : undefined
    const broker = config?.get<string>('auth.defaults.passwords', 'users') ?? 'users'
    const expire = config?.get<number>(`auth.passwords.${broker}.expire`, 60) ?? 60
    const mail: ResetPasswordMail = {
      subject: 'Reset Password Notification',
      lines: ['You are receiving this email because we received a password reset request for your account.'],
      actionText: 'Reset Password',
      actionUrl: this.resetUrl(user),
      outroLines: [
        `This password reset link will expire in ${expire} minutes.`,
        'If you did not request a password reset, no further action is required.',
      ],
    }
    return mail
  }

  resetUrl(notifiable: CanResetPassword): string {
    if (createUrlCallback !== undefined) return createUrlCallback(notifiable, this.token)
    const email = notifiable.getEmailForPasswordReset()
    const container = currentContainer()
    if (container?.bound(UrlGenerator)) {
      const url = container.make(UrlGenerator)
      return url.hasRoute('password.reset')
        ? url.route('password.reset', { token: this.token, email })
        : url.to(`/reset-password/${encodeURIComponent(this.token)}`, { email })
    }
    return `/reset-password/${encodeURIComponent(this.token)}?email=${encodeURIComponent(email)}`
  }
}
