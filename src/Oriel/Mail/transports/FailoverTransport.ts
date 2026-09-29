import type { MailTransport, OutgoingMessage, SentMessage } from '@orieljs/contracts'
import { AllMailersFailedError } from '../errors'

/** Tries each transport in order, returning the first success (Laravel's `failover` mailer). */
export class FailoverTransport implements MailTransport {
  constructor(
    private readonly transports: MailTransport[],
    private readonly names: string[],
  ) {}

  async send(message: OutgoingMessage): Promise<SentMessage> {
    const causes: unknown[] = []
    for (const transport of this.transports) {
      try {
        return await transport.send(message)
      } catch (error) {
        causes.push(error)
      }
    }
    throw new AllMailersFailedError(this.names, causes)
  }
}
