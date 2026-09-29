import { randomUUID } from 'node:crypto'
import { LogManager as LogManagerToken, type MailTransport, type OutgoingMessage, type SentMessage } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { formatAddress } from '../address'

/** Writes the message through LogManager (a channel from config, or the default channel) when bound, else console.log. */
export class LogTransport implements MailTransport {
  constructor(private readonly channel?: string) {}

  async send(message: OutgoingMessage): Promise<SentMessage> {
    const dump = formatMessage(message)
    const container = currentContainer()
    if (container?.bound(LogManagerToken)) {
      const manager = container.make(LogManagerToken)
      const logger = this.channel ? manager.channel(this.channel) : manager
      logger.info(dump)
    } else {
      console.log(dump)
    }
    return { messageId: randomUUID(), message }
  }
}

function formatMessage(message: OutgoingMessage): string {
  const lines = [
    `To: ${message.to.map(formatAddress).join(', ')}`,
    message.cc.length > 0 ? `Cc: ${message.cc.map(formatAddress).join(', ')}` : undefined,
    message.bcc.length > 0 ? `Bcc: ${message.bcc.map(formatAddress).join(', ')}` : undefined,
    `From: ${formatAddress(message.from)}`,
    `Subject: ${message.subject}`,
    '',
    message.text ?? stripHtml(message.html ?? ''),
  ]
  return lines.filter((line): line is string => line !== undefined).join('\n')
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, '')
}
