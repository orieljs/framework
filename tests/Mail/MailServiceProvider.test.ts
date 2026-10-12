import { ClassRegistry as ClassRegistryToken, ConfigRepository, MailManager as MailManagerToken } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { Container } from '@orieljs/container'
import { Application } from '@orieljs/foundation'
import { ArrayTransport, Mail, MailManager, MailServiceProvider, QueuedMailSender } from '@orieljs/mail'
import { afterEach, expect, test } from 'vitest'

afterEach(() => Container.setInstance(undefined))

test('registers a MailManager singleton and merges config/mail defaults', async () => {
  const app = new Application('/tmp/oriel-mail-test')
  app.instance(ConfigRepository, new Repository({}))
  await app.register(MailServiceProvider)
  await app.boot()

  const manager = app.make(MailManagerToken)
  expect(manager).toBeInstanceOf(MailManager)
  expect(app.make(MailManagerToken)).toBe(manager)
  expect(typeof app.make(QueuedMailSender).sendNow).toBe('function')

  const config = app.make(ConfigRepository)
  expect(config.get('mail.default')).toBe('log')
  expect(config.get('mail.mailers.smtp.port')).toBe(2525)
  expect(config.get('mail.mailers.failover.mailers')).toEqual(['smtp', 'log'])
  expect(config.get('mail.from')).toEqual({ address: 'hello@example.com', name: 'Example' })
})

test('app-provided config wins over the package defaults (mergeConfigFrom, shallow)', async () => {
  const app = new Application('/tmp/oriel-mail-test')
  app.instance(ConfigRepository, new Repository({ mail: { default: 'array' } }))
  await app.register(MailServiceProvider)

  const config = app.make(ConfigRepository)
  expect(config.get('mail.default')).toBe('array')
  expect(config.get('mail.mailers.array')).toEqual({ transport: 'array' }) // package default still filled in
})

test('register() registers SendQueuedMailable in ClassRegistry, before boot() ever runs', async () => {
  const app = new Application('/tmp/oriel-mail-test')
  app.instance(ConfigRepository, new Repository({}))
  await app.register(MailServiceProvider)

  // Not booted yet — proves the registration happened in register(), per the Queue/Bus protocol rule.
  const registry = app.make(ClassRegistryToken)
  expect(registry.has('Mail.SendQueuedMailable')).toBe(true)
})

test('an end-to-end send through the Mail facade, resolved from a real Application', async () => {
  const app = new Application('/tmp/oriel-mail-test')
  app.instance(ConfigRepository, new Repository({ mail: { default: 'array' } }))
  await app.register(MailServiceProvider)
  await app.boot()
  Container.setInstance(app)

  let captured: ArrayTransport | undefined
  app.make(MailManagerToken).extend('array', () => (captured = new ArrayTransport()))

  await Mail.send({
    envelope: async () => ({ subject: 'Welcome', to: [{ address: 'ann@example.com' }] }),
    content: async () => ({ htmlString: '<p>Hi</p>' }),
  })

  expect(captured?.sent).toHaveLength(1)
  expect(captured?.sent[0]?.subject).toBe('Welcome')
})
