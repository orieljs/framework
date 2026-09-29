import { token, type Mailable, type SentMessage } from '@orieljs/contracts'
import type { RecipientOverrides } from './Mailer'

/**
 * Internal-only token. `SendQueuedMailable.handle()` runs on the worker, where the mailable's ShouldQueue fields
 * are still set — calling the public `Mailer.send()` there would re-detect it as queueable and dispatch it again,
 * forever. `MailServiceProvider` binds this to the *same* MailManager instance as the public `MailManager` token,
 * so `sendNow()` here always delivers immediately.
 */
export interface QueuedMailSender {
  sendNow(mailerName: string | undefined, mailable: Mailable, overrides?: RecipientOverrides): Promise<SentMessage>
}
export const QueuedMailSender = token<QueuedMailSender>('Mail.QueuedMailSender')
