import { createHash } from 'node:crypto'
import { ConfigRepository, UrlGenerator, type MustVerifyEmail, type Notification } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'

/** What the default toMail() returns: Laravel's verification mail, as plain data (the mail channel renders it). */
export interface VerifyEmailMail {
  subject: string
  lines: string[]
  actionText: string
  actionUrl: string
  outroLines: string[]
}

/** The user the notification is for (AuthenticatableModel provides this). */
export type VerifiableUser = MustVerifyEmail & { getKey?(): unknown; getAuthIdentifier?(): unknown }

let createUrlCallback: ((notifiable: VerifiableUser) => string) | undefined
let toMailCallback: ((notifiable: VerifiableUser, url: string) => unknown) | undefined

/**
 * Laravel's VerifyEmail notification: a link to the `verification.verify` route signed for
 * config('auth.verification.expire', 60) minutes, with the user's key as {id} and the sha1 of their email as {hash}.
 */
export class VerifyEmail implements Notification {
  /** Build the verification URL yourself (e.g. for a SPA front end). */
  static createUrlUsing(callback: ((notifiable: VerifiableUser) => string) | undefined): void {
    createUrlCallback = callback
  }

  /** Build the mail yourself (e.g. a MailMessage from the Notifications component). */
  static toMailUsing(callback: ((notifiable: VerifiableUser, url: string) => unknown) | undefined): void {
    toMailCallback = callback
  }

  via(): string[] {
    return ['mail']
  }

  toMail(notifiable: object): unknown {
    const user = notifiable as VerifiableUser
    const url = this.verificationUrl(user)
    if (toMailCallback !== undefined) return toMailCallback(user, url)
    const mail: VerifyEmailMail = {
      subject: 'Verify Email Address',
      lines: ['Please click the button below to verify your email address.'],
      actionText: 'Verify Email Address',
      actionUrl: url,
      outroLines: ['If you did not create an account, no further action is required.'],
    }
    return mail
  }

  verificationUrl(notifiable: VerifiableUser): string {
    if (createUrlCallback !== undefined) return createUrlCallback(notifiable)
    const container = currentContainer()
    if (container === undefined || !container.bound(UrlGenerator)) {
      throw new Error('VerifyEmail needs the UrlGenerator (Routing) to sign the verification link.')
    }
    const config = container.bound(ConfigRepository) ? container.make(ConfigRepository) : undefined
    const minutes = Number(config?.get<number>('auth.verification.expire', 60) ?? 60)
    const id = typeof notifiable.getKey === 'function' ? notifiable.getKey() : notifiable.getAuthIdentifier?.()
    const hash = createHash('sha1').update(notifiable.getEmailForVerification()).digest('hex')
    return container.make(UrlGenerator).temporarySignedRoute('verification.verify', minutes * 60, { id, hash })
  }
}
