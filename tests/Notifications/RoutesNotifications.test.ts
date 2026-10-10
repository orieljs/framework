import { NotificationDispatcher as NotificationDispatcherToken, type Notification, type NotificationDispatcher } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import * as notifications from '@orieljs/notifications'
import { NotificationDispatcherUnavailableError, RoutesNotifications } from '@orieljs/notifications'
import { afterEach, expect, test, vi } from 'vitest'

class BaseUser {
  constructor(
    private key: number,
    public email?: string,
  ) {}
  getKey() {
    return this.key
  }
}
class User extends RoutesNotifications(BaseUser) {}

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
  class SlackUser extends RoutesNotifications(BaseUser) {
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

test('RoutesNotifications only routes and sends: the stored notifications are the database relations', () => {
  const user = new User(1) as unknown as Record<string, unknown>
  for (const method of ['notifications', 'unreadNotifications', 'readNotifications']) expect(user[method]).toBeUndefined()
  for (const name of ['Notifiable', 'fetchNotifications', 'parseStoredDate']) expect(notifications).not.toHaveProperty(name)
})
