import { Repository } from '@orieljs/config'
import { mailWarnings } from '@orieljs/mail'
import { expect, test } from 'vitest'

const missing = () => false
const mail = (config: Record<string, unknown>) => new Repository({ mail: config })
const smtp = { transport: 'smtp', host: '127.0.0.1', port: 2525 }

test('an smtp default without nodemailer warns, naming the mailer and the install command', () => {
  expect(mailWarnings(mail({ default: 'smtp', mailers: { smtp } }), missing)).toEqual([
    expect.stringMatching(/^The \[smtp\] mailer needs the nodemailer package, which isn't installed\. Install it with: (npm install|pnpm add|yarn add|bun add) nodemailer$/),
  ])
})

test('so does a failover default listing an smtp mailer, once, though the list names itself', () => {
  const config = mail({ default: 'failover', mailers: { failover: { transport: 'failover', mailers: ['resend', 'failover', 'log'] }, resend: smtp, log: { transport: 'log' } } })
  expect(mailWarnings(config, missing)).toEqual([expect.stringContaining('The [resend] mailer needs the nodemailer package')])
})

test("a log default doesn't warn, though mail.mailers lists smtp", () => {
  expect(mailWarnings(mail({ default: 'log', mailers: { smtp, log: { transport: 'log' } } }), missing)).toEqual([])
})

test('nothing when nodemailer resolves', () => {
  expect(mailWarnings(mail({ default: 'smtp', mailers: { smtp } }), () => true)).toEqual([])
})
