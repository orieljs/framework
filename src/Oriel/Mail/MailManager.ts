import {
  ConfigRepository,
  type Address,
  type Container,
  type Mailable,
  type MailManager as MailManagerContract,
  type MailRecipient,
  type MailTransport,
  type PendingMail,
  type SentMessage,
} from '@orieljs/contracts'
import { ArrayTransport } from './transports/ArrayTransport'
import { FailoverTransport } from './transports/FailoverTransport'
import { LogTransport } from './transports/LogTransport'
import { SmtpTransport, type SmtpConfig } from './transports/SmtpTransport'
import { UnknownMailerError, UnknownMailTransportError } from './errors'
import { MailerImpl, type RecipientOverrides } from './Mailer'
import { SendQueuedMailable } from './Jobs/SendQueuedMailable'
import type { QueuedMailSender } from './QueuedMailSender'

type TransportFactory = (config: Record<string, unknown>) => MailTransport

export class MailManager implements MailManagerContract, QueuedMailSender {
  private readonly mailers = new Map<string, MailerImpl>()
  private readonly drivers = new Map<string, TransportFactory>([
    ['array', () => new ArrayTransport()],
    ['log', (config) => new LogTransport(config.channel as string | undefined)],
    [
      'smtp',
      (config) =>
        new SmtpTransport({
          host: String(config.host ?? '127.0.0.1'),
          port: Number(config.port ?? 2525),
          encryption: (config.encryption as SmtpConfig['encryption']) ?? null,
          username: config.username as string | undefined,
          password: config.password as string | undefined,
        }),
    ],
  ])

  constructor(private readonly container: Container) {}

  private config(): ConfigRepository {
    return this.container.make(ConfigRepository)
  }

  mailer(name?: string): MailerImpl {
    const mailerName = name ?? this.config().get<string>('mail.default', 'log')
    const cached = this.mailers.get(mailerName)
    if (cached) return cached
    const config = this.config().get<Record<string, unknown> | undefined>(`mail.mailers.${mailerName}`)
    if (!config) throw new UnknownMailerError(mailerName)
    const transport = this.buildTransport(String(config.transport ?? ''), config)
    const from = this.config().get<Address | undefined>('mail.from')
    const impl = new MailerImpl(mailerName, transport, from, (mailerNameArg, mailable, overrides) =>
      new SendQueuedMailable(mailerNameArg, mailable, overrides?.to, overrides?.cc, overrides?.bcc),
    )
    this.mailers.set(mailerName, impl)
    return impl
  }

  private buildTransport(transportName: string, config: Record<string, unknown>): MailTransport {
    if (transportName === 'failover') {
      const names = (config.mailers as string[] | undefined) ?? []
      const transports = names.map((mailerName) => {
        const mailerConfig = this.config().get<Record<string, unknown> | undefined>(`mail.mailers.${mailerName}`)
        if (!mailerConfig) throw new UnknownMailerError(mailerName)
        return this.buildTransport(String(mailerConfig.transport ?? ''), mailerConfig)
      })
      return new FailoverTransport(transports, names)
    }
    const factory = this.drivers.get(transportName)
    if (!factory) throw new UnknownMailTransportError(transportName)
    return factory(config)
  }

  to(recipients: MailRecipient | MailRecipient[]): PendingMail {
    return this.mailer().to(recipients)
  }

  async send(mailable: Mailable): Promise<SentMessage | undefined> {
    return this.mailer().send(mailable)
  }

  async queue(mailable: Mailable): Promise<void> {
    await this.mailer().queue(mailable)
  }

  /** QueuedMailSender: always delivers immediately (see QueuedMailSender.ts for why this must bypass send()). */
  async sendNow(mailerName: string | undefined, mailable: Mailable, overrides?: RecipientOverrides): Promise<SentMessage> {
    return this.mailer(mailerName).sendNow(mailable, overrides)
  }

  extend(transport: string, factory: TransportFactory): void {
    this.drivers.set(transport, factory)
  }
}
