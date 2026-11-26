import type { Mailable, OutgoingMessage, SentMessage } from '@orieljs/contracts'

/** Laravel's MessageSending: a message is about to go; a listener that returns false stops it. */
export class MessageSending {
  constructor(
    readonly message: OutgoingMessage,
    readonly data: { mailable: Mailable },
  ) {}
}

/** Laravel's MessageSent: the transport took the message. */
export class MessageSent {
  constructor(
    readonly message: OutgoingMessage,
    readonly sent: SentMessage,
    readonly data: { mailable: Mailable },
  ) {}
}
