import {
  DatabaseManager as DatabaseManagerToken,
  NotificationDispatcher as NotificationDispatcherToken,
  type Notification,
  type NotificationDispatcher,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Notifiable, NotificationDispatcherUnavailableError } from '@orieljs/notifications'
import { afterEach, expect, test, vi } from 'vitest'
import { FakeDatabaseManager } from './support/FakeDatabase'

class BaseUser {
  constructor(
    private key: number,
    public email?: string,
  ) {}
  getKey() {
    return this.key
  }
}
class User extends Notifiable(BaseUser) {}

afterEach(() => Container.setInstance(undefined))

test('notify() dispatches through NotificationDispatcher.send()', async () => {
  const send = vi.fn().mockResolvedValue(undefined)
  const container = new Container()
  container.instance(NotificationDispatcherToken, { send } as unknown as NotificationDispatcher)
  Container.setInstance(container)

  const user = new User(1, 'ann@example.com')
  const notification: Notification = { via: () => ['mail'] }
  await user.notify(notification)
  expect(send).toHaveBeenCalledWith(user, notification)
})

test('notifyNow() dispatches through NotificationDispatcher.sendNow(), with an optional channel list', async () => {
  const sendNow = vi.fn().mockResolvedValue(undefined)
  const container = new Container()
  container.instance(NotificationDispatcherToken, { sendNow } as unknown as NotificationDispatcher)
  Container.setInstance(container)

  const user = new User(1)
  const notification: Notification = { via: () => ['mail'] }
  await user.notifyNow(notification, ['database'])
  expect(sendNow).toHaveBeenCalledWith(user, notification, ['database'])
})

test('notify() with the Notifications component unregistered throws NotificationDispatcherUnavailableError', async () => {
  const user = new User(1)
  await expect(user.notify({ via: () => ['mail'] })).rejects.toThrow(NotificationDispatcherUnavailableError)
})

test('routeNotificationFor("mail") reads the email property by default', () => {
  const user = new User(1, 'ann@example.com')
  expect(user.routeNotificationFor('mail', { via: () => ['mail'] })).toBe('ann@example.com')
})

test('routeNotificationFor("database") returns the instance itself', () => {
  const user = new User(1)
  expect(user.routeNotificationFor('database', { via: () => ['database'] })).toBe(user)
})

test('a custom routeNotificationForSlack() method wins over the default resolution', () => {
  class SlackUser extends Notifiable(BaseUser) {
    routeNotificationForSlack() {
      return '#general'
    }
  }
  const user = new SlackUser(1)
  expect(user.routeNotificationFor('slack', { via: () => ['slack'] })).toBe('#general')
})

test('an unknown channel with no default resolution returns undefined', () => {
  const user = new User(1)
  expect(user.routeNotificationFor('sms', { via: () => ['sms'] })).toBeUndefined()
})

test('notifications()/unreadNotifications()/readNotifications() query by class name + getKey()', async () => {
  const db = new FakeDatabaseManager()
  const container = new Container()
  container.instance(DatabaseManagerToken, db)
  Container.setInstance(container)

  await db.connection().table('notifications').insert({
    id: 'a',
    type: 'N',
    notifiable_type: 'User',
    notifiable_id: 5,
    data: '{}',
    read_at: null,
    created_at: new Date('2026-01-01'),
    updated_at: new Date('2026-01-01'),
  })
  await db.connection().table('notifications').insert({
    id: 'b',
    type: 'N',
    notifiable_type: 'User',
    notifiable_id: 5,
    data: '{}',
    read_at: new Date('2026-01-02'),
    created_at: new Date('2026-01-02'),
    updated_at: new Date('2026-01-02'),
  })

  const user = new User(5)
  expect((await user.notifications()).map((n) => n.id)).toEqual(['b', 'a'])
  expect((await user.unreadNotifications()).map((n) => n.id)).toEqual(['a'])
  expect((await user.readNotifications()).map((n) => n.id)).toEqual(['b'])
})
