import { randomUUID } from 'node:crypto'
import type { MailTransport, OutgoingMessage, SentMessage } from '@orieljs/contracts'

/** In-memory transport backing the `array` mailer: never leaves the process, so tests can inspect `sent`. */
export class ArrayTransport implements MailTransport {
  readonly sent: OutgoingMessage[] = []

  async send(message: OutgoingMessage): Promise<SentMessage> {
    this.sent.push(message)
    return { messageId: randomUUID(), message }
  }

  flush(): void {
    this.sent.length = 0
  }
}
