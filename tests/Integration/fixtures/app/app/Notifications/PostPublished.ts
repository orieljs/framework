import { MailMessage, Notification } from '@orieljs/framework'
import type { Notifiable } from '@orieljs/framework/contracts'

/** Queueable: it carries a queue name, which is how a notification opts in. */
export class PostPublished extends Notification {
  queue = 'default'

  constructor(public readonly title: string = 'Untitled') {
    super()
  }

  via(_notifiable: Notifiable): string[] {
    return ['mail', 'database']
  }

  toMail(_notifiable: Notifiable): MailMessage {
    return new MailMessage().subject('Post published').line(`"${this.title}" is live.`)
  }

  toArray(_notifiable: Notifiable): Record<string, unknown> {
    return { title: this.title }
  }
}
