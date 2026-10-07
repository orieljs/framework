import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

export interface LoggedMail {
  to: string
  subject: string
  /** Every link in the mail, in order. */
  urls: string[]
}

/**
 * The mails sent to `to`, oldest first, from the app's mail log (MAIL_MAILER=log, MAIL_LOG_CHANNEL=mail write
 * storage/logs/mail.log: pino JSON lines with the whole mail in `msg`).
 */
export async function mailsTo(appDir: string, to: string): Promise<LoggedMail[]> {
  const mails: LoggedMail[] = []
  const log = await readFile(join(appDir, 'storage/logs/mail.log'), 'utf8').catch(() => '')
  const recipient = new RegExp(`^To: .*${to.replace(/[.+]/g, '\\$&')}`, 'm')
  for (const line of log.split('\n')) {
    if (!line.includes(to)) continue
    let message = line
    try {
      message = String((JSON.parse(line) as { msg?: unknown }).msg ?? line)
    } catch {
      // Not JSON: the raw line.
    }
    if (!recipient.test(message)) continue
    const urls = (message.match(/https?:\/\/[^\s"'<>)\]]+/g) ?? []).map((url) => url.replace(/&amp;/g, '&'))
    mails.push({ to, subject: /^Subject: (.*)$/m.exec(message)?.[1]?.trim() ?? '', urls })
  }
  return mails
}

/**
 * The first link containing `path` (e.g. "/verify-email/") in the newest mail to `to` with this subject, waiting up to
 * 10 s for the mail to be written.
 */
export async function mailLink(appDir: string, to: string, subject: string, path: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const url = (await mailsTo(appDir, to)).filter((m) => m.subject === subject).at(-1)?.urls.find((u) => u.includes(path))
    if (url) return url
    await sleep(250)
  }
  throw new Error(`No "${subject}" mail to ${to} with a ${path} link in ${join(appDir, 'storage/logs/mail.log')}.`)
}

/** A fresh address per test: the reset broker sends one mail per user per 60 s, and users must not collide. */
export const uniqueEmail = (tag = 'e2e'): string => `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}@example.com`
