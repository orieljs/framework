import type { ConfigRepository } from '@orieljs/contracts'
import { canResolve, installCommand } from '@orieljs/support'

interface MailerConfig {
  transport?: string
  mailers?: string[]
}

/**
 * What the mail set-up lacks: an smtp mailer the app sends through (the default, or one a failover default lists)
 * without nodemailer installed. Mailers the app only lists aren't checked: every app lists an smtp one.
 */
export function mailWarnings(config: ConfigRepository, resolves: (packageName: string) => boolean = (name) => canResolve(name, import.meta.url)): string[] {
  const mailers = config.get<Record<string, MailerConfig>>('mail.mailers', {})
  const name = config.get<string>('mail.default', 'log')
  const used = new Set<string>([name])
  if (mailers[name]?.transport === 'failover') for (const listed of mailers[name]?.mailers ?? []) used.add(listed)
  const warnings: string[] = []
  for (const mailer of used) {
    if (mailers[mailer]?.transport === 'smtp' && !resolves('nodemailer')) {
      warnings.push(`The [${mailer}] mailer needs the nodemailer package, which isn't installed. Install it with: ${installCommand('nodemailer')}`)
    }
  }
  return warnings
}
