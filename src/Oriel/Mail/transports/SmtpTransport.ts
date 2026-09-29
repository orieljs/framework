import nodemailer from 'nodemailer'
import type { MailTransport, OutgoingMessage, SentMessage } from '@orieljs/contracts'
import { formatAddress } from '../address'

export interface SmtpConfig {
  host: string
  port: number
  encryption?: 'tls' | 'ssl' | null
  username?: string
  password?: string
}

/** The minimal nodemailer surface this transport needs — lets tests inject a fake without a real Transporter. */
export interface MailTransporter {
  sendMail(options: Record<string, unknown>): Promise<{ messageId: string }>
}

export type TransporterFactory = (config: SmtpConfig) => MailTransporter

const defaultFactory: TransporterFactory = (config) =>
  nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.encryption === 'ssl',
    requireTLS: config.encryption === 'tls',
    auth: config.username ? { user: config.username, pass: config.password } : undefined,
  })

export class SmtpTransport implements MailTransport {
  private readonly transporter: MailTransporter

  constructor(config: SmtpConfig, factory: TransporterFactory = defaultFactory) {
    this.transporter = factory(config)
  }

  async send(message: OutgoingMessage): Promise<SentMessage> {
    const info = await this.transporter.sendMail({
      from: formatAddress(message.from),
      to: message.to.map(formatAddress),
      cc: message.cc.length > 0 ? message.cc.map(formatAddress) : undefined,
      bcc: message.bcc.length > 0 ? message.bcc.map(formatAddress) : undefined,
      replyTo: message.replyTo.length > 0 ? message.replyTo.map(formatAddress) : undefined,
      subject: message.subject,
      html: message.html,
      text: message.text,
      headers: message.headers,
      attachments: message.attachments.map((attachment) => ({
        filename: attachment.name,
        path: attachment.path,
        content: attachment.data,
        contentType: attachment.mime,
      })),
    })
    return { messageId: info.messageId, message }
  }
}
