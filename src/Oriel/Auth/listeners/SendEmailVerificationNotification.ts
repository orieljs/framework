import type { MustVerifyEmail } from '@orieljs/contracts'
import type { Registered } from '../events'

/**
 * Laravel's SendEmailVerificationNotification, listening for Registered (AuthServiceProvider registers it): a new
 * user who must verify their email, and hasn't, gets the VerifyEmail mail.
 */
export class SendEmailVerificationNotification {
  async handle(event: Registered): Promise<void> {
    const user = event.user as Partial<MustVerifyEmail>
    if (typeof user.hasVerifiedEmail !== 'function' || typeof user.sendEmailVerificationNotification !== 'function') return
    if (!user.hasVerifiedEmail()) await user.sendEmailVerificationNotification()
  }
}
