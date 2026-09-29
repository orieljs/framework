import { Mailable } from '@orieljs/framework'
import type { Content, Envelope } from '@orieljs/framework/contracts'

/** Queueable: it carries a queue name, which is how a mailable opts in. */
export class WelcomeMail extends Mailable {
  queue = 'default'

  constructor(public readonly name: string = 'friend') {
    super()
  }

  override async envelope(): Promise<Envelope> {
    return { subject: 'Welcome' }
  }

  override async content(): Promise<Content> {
    return { view: 'mail.welcome', with: { name: this.name } }
  }
}
