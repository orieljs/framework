import { NotificationDispatcher, type Authenticatable, type MustVerifyEmail, type Notifiable, type Notification } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { ResetPassword } from './notifications/ResetPassword'
import { VerifyEmail } from './notifications/VerifyEmail'

/**
 * The part of a model (Contracts/Database ModelInstance) the mixin needs. getKey() is left out: declared here, its
 * `unknown` would cover the model's own key type (a string, a number or a bigint) on every user model.
 */
export interface AuthModelBase {
  getKeyName(): string
  getAttribute<T = unknown>(key: string): T
  setAttribute(key: string, value: unknown): unknown
  save(): Promise<boolean>
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AuthModelConstructor = new (...args: any[]) => AuthModelBase

let verificationSender: ((user: MustVerifyEmail) => Promise<void>) | undefined

/** Send the email verification yourself instead of the VerifyEmail notification (undefined restores the default). */
export function sendEmailVerificationUsing(callback: ((user: MustVerifyEmail) => Promise<void>) | undefined): void {
  verificationSender = callback
}

/** Sends a notification through user.notify() (the Notifications mixin), else the NotificationDispatcher token. */
export async function sendNotification(user: unknown, notification: Notification): Promise<void> {
  const notifiable = user as Notifiable & { notify?(notification: Notification): Promise<void> }
  if (typeof notifiable.notify === 'function') return notifiable.notify(notification)
  const container = currentContainer()
  if (container?.bound(NotificationDispatcher)) return container.make(NotificationDispatcher).send(notifiable, notification)
  throw new Error(
    'Unable to send the notification: give the user model a notify() method (Notifiable) or register the Notifications component.',
  )
}

/**
 * Laravel's Illuminate\Foundation\Auth\User traits (Authenticatable, CanResetPassword, MustVerifyEmail) as a mixin:
 * `class User extends AuthenticatableModel(Model) {}`. Columns: the primary key, `password`, `remember_token`,
 * `email`, `email_verified_at`.
 */
export function AuthenticatableModel<TBase extends AuthModelConstructor>(Base: TBase) {
  return class AuthenticatableUser extends Base implements Authenticatable, MustVerifyEmail {
    getAuthIdentifierName(): string {
      return this.getKeyName()
    }

    /** The model's key, typed as the model's getKey() is. */
    getAuthIdentifier(): InstanceType<TBase> extends { getKey(): infer K } ? K : unknown {
      return (this as unknown as { getKey(): never }).getKey()
    }

    getAuthPasswordName(): string {
      return 'password'
    }

    getAuthPassword(): string {
      const password = this.getAttribute<unknown>(this.getAuthPasswordName())
      return typeof password === 'string' ? password : ''
    }

    getRememberToken(): string | undefined {
      const token = this.getAttribute<unknown>(this.getRememberTokenName())
      return typeof token === 'string' && token !== '' ? token : undefined
    }

    setRememberToken(value: string): void {
      this.setAttribute(this.getRememberTokenName(), value)
    }

    getRememberTokenName(): string {
      return 'remember_token'
    }

    getEmailForPasswordReset(): string {
      return String(this.getAttribute<unknown>('email') ?? '')
    }

    sendPasswordResetNotification(token: string): Promise<void> {
      return sendNotification(this, new ResetPassword(token))
    }

    hasVerifiedEmail(): boolean {
      const verifiedAt = this.getAttribute<unknown>('email_verified_at')
      return verifiedAt !== null && verifiedAt !== undefined
    }

    markEmailAsVerified(): Promise<boolean> {
      this.setAttribute('email_verified_at', new Date())
      return this.save()
    }

    getEmailForVerification(): string {
      return String(this.getAttribute<unknown>('email') ?? '')
    }

    /** Sends the VerifyEmail notification (a signed link), or what sendEmailVerificationUsing() configured. */
    async sendEmailVerificationNotification(): Promise<void> {
      if (verificationSender !== undefined) return verificationSender(this)
      return sendNotification(this, new VerifyEmail())
    }
  }
}
