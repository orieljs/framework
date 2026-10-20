import { MailMessage, Notification } from '@orieljs/framework'

export class InvoicePaid extends Notification {
  constructor(readonly amount: string) {
    super()
  }

  via(): string[] {
    return ['mail', 'database']
  }

  toMail(): MailMessage {
    return new MailMessage().subject('Invoice paid').line(`We received your payment of ${this.amount}.`)
  }

  toDatabase(): Record<string, unknown> {
    return { amount: this.amount }
  }
}
