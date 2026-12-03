import { ClassRegistry as ClassRegistryToken, ConfigRepository, MailManager as MailManagerToken } from '@orieljs/contracts'
import { ServiceProvider, warnAtBoot } from '@orieljs/support'
import { SendQueuedMailable } from './Jobs/SendQueuedMailable'
import { MailManager } from './MailManager'
import { QueuedMailSender } from './QueuedMailSender'
import { mailWarnings } from './warnings'

export class MailServiceProvider extends ServiceProvider {
  override register(): void {
    this.mergeConfigFrom(
      {
        default: 'log',
        mailers: {
          smtp: { transport: 'smtp', host: '127.0.0.1', port: 2525 },
          log: { transport: 'log' },
          array: { transport: 'array' },
          failover: { transport: 'failover', mailers: ['smtp', 'log'] },
        },
        from: { address: 'hello@example.com', name: 'Example' },
      },
      'mail',
    )
    this.app.singleton(MailManagerToken, (container) => new MailManager(container))
    // The internal token the queued job delivers through (see QueuedMailSender.ts): the named mailer's sendNow(),
    // with the job's recipients. The MailManager bound just above is this package's, so its mailers take them.
    this.app.singleton(QueuedMailSender, (container) => {
      const manager = container.make(MailManagerToken) as MailManager
      return { sendNow: (mailerName, mailable, overrides) => manager.mailer(mailerName).sendNow(mailable, overrides) }
    })
    // Namespaced name, registered in register() (not boot()) — the Queue/Bus protocol rule for wrapper classes.
    // ClassRegistry is safe to use here: Application's own constructor binds it before any provider registers.
    this.app.make(ClassRegistryToken).register(SendQueuedMailable, 'Mail.SendQueuedMailable')
  }

  /** Warns, at boot and in `oriel about`, when a mailer the app sends through needs a package it hasn't installed. */
  override boot(): void {
    for (const warning of mailWarnings(this.app.make(ConfigRepository))) warnAtBoot(this.app, warning)
  }
}
