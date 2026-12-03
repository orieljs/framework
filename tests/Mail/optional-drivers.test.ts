import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application, Cache, DB, Mail, Mailable, Queue } from '@orieljs/framework'
import { ConfigRepository, type Content, type Envelope, type OutgoingMessage } from '@orieljs/framework/contracts'
import { Repository } from '@orieljs/config'
import { LogManager } from '@orieljs/contracts'
import { MailServiceProvider, SmtpTransport } from '@orieljs/mail'
import { bootWarnings, importOptional } from '@orieljs/support'
import { describe, expect, test, vi } from 'vitest'

vi.mock('@orieljs/support', async (original) => {
  const actual = await original<typeof import('@orieljs/support')>()
  return {
    ...actual,
    // ioredis and nodemailer are missing; anything else loads as usual.
    importOptional: vi.fn(async (packageName: string, neededFor: string, load: () => Promise<unknown>) => {
      if (packageName === 'ioredis' || packageName === 'nodemailer') throw new actual.MissingPackageError(packageName, neededFor, `npm install ${packageName}`)
      return load()
    }),
    canResolve: (name: string, from?: string | URL) => name !== 'nodemailer' && name !== 'ioredis' && actual.canResolve(name, from),
  }
})

const message: OutgoingMessage = {
  from: { address: 'hello@example.com' },
  to: [{ address: 'ann@example.com' }],
  cc: [],
  bcc: [],
  replyTo: [],
  subject: 'Welcome',
  html: '<p>Hi</p>',
  text: 'Hi',
  attachments: [],
  headers: {},
}

class Welcome extends Mailable {
  override async envelope(): Promise<Envelope> {
    return { subject: 'Welcome', to: ['ann@example.com'], from: 'hello@example.com' }
  }
  override async content(): Promise<Content> {
    return { htmlString: '<p>Hi</p>' }
  }
}

class Tidy {
  handle() {}
}

describe('mail without nodemailer', () => {
  test('the smtp mailer without nodemailer says to install it, when it first sends', async () => {
    const transport = new SmtpTransport({ host: 'smtp.test', port: 587 })
    await expect(transport.send(message)).rejects.toMatchObject({ name: 'MissingPackageError', packageName: 'nodemailer', neededFor: 'The smtp mailer' })
  })

  test('an app on the database, sync and log drivers never imports either', async () => {
    vi.mocked(importOptional).mockClear()
    const dir = mkdtempSync(join(tmpdir(), 'oriel-optional-'))
    try {
      const app = await Application.configure({ basePath: dir }).create()
      const config = app.make(ConfigRepository)
      config.set('app.key', `base64:${Buffer.alloc(32, 3).toString('base64')}`)
      config.set('database.default', 'sqlite')
      config.set('database.connections.sqlite', { driver: 'sqlite', database: ':memory:' })
      config.set('cache.default', 'database')
      config.set('queue.default', 'sync')
      config.set('mail.default', 'log')
      config.set('logging.default', 'null')
      config.set('logging.channels.null', { driver: 'null' })
      await app.boot()
      await app.run(async () => {
        await DB.connection().getSchemaBuilder().create('cache', (t) => {
          t.string('key').primary()
          t.mediumText('value')
          t.integer('expiration')
        })
        await Cache.put('a', 1, 60)
        expect(await Cache.get('a')).toBe(1)
        await Queue.push(new Tidy())
        await Mail.send(new Welcome())
      })
      await app.shutdown?.()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    const asked = vi.mocked(importOptional).mock.calls.map(([name]) => name)
    expect(asked).not.toContain('ioredis')
    expect(asked).not.toContain('nodemailer')
  })
})

test('an smtp default without nodemailer warns once at boot, through the log, and imports nothing', async () => {
  const app = new Application(mkdtempSync(join(tmpdir(), 'oriel-mail-warn-')))
  app.instance(ConfigRepository, new Repository({ mail: { default: 'smtp' } }))
  const warning = vi.fn()
  app.instance(LogManager, { warning } as never)
  await app.register(MailServiceProvider)
  await app.boot()
  expect(warning).toHaveBeenCalledTimes(1)
  expect(String(warning.mock.calls[0]![0])).toContain('The [smtp] mailer needs the nodemailer package')
  expect(bootWarnings(app)).toHaveLength(1)
  expect(vi.mocked(importOptional).mock.calls.map(([name]) => name)).not.toContain('nodemailer')
})
