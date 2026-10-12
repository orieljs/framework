import {
  ClassRegistry as ClassRegistryToken,
  ConfigRepository,
  DatabaseManager as DatabaseManagerToken,
  MailManager as MailManagerToken,
  NotificationDispatcher as NotificationDispatcherToken,
  type Mailable,
  type MailManager,
  type Notifiable,
  type Notification as NotificationContract,
} from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { Container } from '@orieljs/container'
import { Application } from '@orieljs/foundation'
import { Dispatcher, Notification, NotificationsServiceProvider } from '@orieljs/notifications'
import { afterEach, expect, test } from 'vitest'
import { FakeDatabaseManager } from './support/FakeDatabase'

afterEach(() => Container.setInstance(undefined))

test('registers a NotificationDispatcher singleton', async () => {
  const app = new Application('/tmp/oriel-notifications-test')
  app.instance(ConfigRepository, new Repository({}))
  await app.register(NotificationsServiceProvider)
  await app.boot()

  const dispatcher = app.make(NotificationDispatcherToken)
  expect(dispatcher).toBeInstanceOf(Dispatcher)
  expect(app.make(NotificationDispatcherToken)).toBe(dispatcher)
})

test('register() registers SendQueuedNotifications and AnonymousNotifiable in ClassRegistry, before boot() ever runs', async () => {
  const app = new Application('/tmp/oriel-notifications-test')
  app.instance(ConfigRepository, new Repository({}))
  await app.register(NotificationsServiceProvider)

  // Not booted yet — proves the registration happened in register(), per the Queue/Bus protocol rule.
  const registry = app.make(ClassRegistryToken)
  expect(registry.has('Notifications.SendQueuedNotifications')).toBe(true)
  expect(registry.has('Notifications.AnonymousNotifiable')).toBe(true)
})

test('boot() registers the mail and database channels, and an end-to-end Notification.send() reaches both', async () => {
  const app = new Application('/tmp/oriel-notifications-test')
  app.instance(ConfigRepository, new Repository({}))
  const db = new FakeDatabaseManager()
  app.instance(DatabaseManagerToken, db)
  const sent: Mailable[] = []
  app.instance(MailManagerToken, {
    sendNow: async (mailable: Mailable) => {
      sent.push(mailable)
      return { messageId: 'x', message: {} }
    },
  } as unknown as MailManager)
  await app.register(NotificationsServiceProvider)
  await app.boot()
  Container.setInstance(app)

  const ann = {
    routeNotificationFor: (channel: string) => (channel === 'mail' ? 'ann@example.com' : undefined),
    getKey: () => 1,
    constructor: { name: 'User' },
  } as unknown as Notifiable

  const notification: NotificationContract = {
    via: () => ['mail', 'database'],
    toMail: () => ({ lines: ['Welcome!'] }),
    toDatabase: () => ({ text: 'Welcome!' }),
  }

  await Notification.send(ann, notification)

  expect(sent).toHaveLength(1)
  const rows = (await db.connection().table('notifications').get()).all()
  expect(rows).toHaveLength(1)
})
