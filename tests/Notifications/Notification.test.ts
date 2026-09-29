import {
  NotificationDispatcher as NotificationDispatcherToken,
  type Notifiable,
  type Notification as NotificationContract,
  type NotificationDispatcher,
} from '@orieljs/contracts'
import { Collection } from '@orieljs/collections'
import { Container } from '@orieljs/container'
import { Notification, NotificationDispatcherUnavailableError } from '@orieljs/notifications'
import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => Container.setInstance(undefined))

class WelcomeNotification extends Notification {
  via(_notifiable: Notifiable): string[] {
    return ['mail', 'database']
  }
  toMail() {
    return { lines: ['Welcome!'] }
  }
}

test('a concrete subclass satisfies the Notification contract: id, via(), and whichever toXxx() it defines', () => {
  const notification: NotificationContract = new WelcomeNotification()
  expect(notification.id).toBeUndefined()
  expect(notification.via({} as Notifiable)).toEqual(['mail', 'database'])
  expect(notification.toMail?.({} as Notifiable)).toEqual({ lines: ['Welcome!'] })
  expect(notification.toDatabase).toBeUndefined()
})

test('id is settable, as the dispatcher does when it is missing', () => {
  const notification = new WelcomeNotification()
  notification.id = 'abc'
  expect(notification.id).toBe('abc')
})

function bindDispatcher(): NotificationDispatcher {
  const fake = {
    send: vi.fn().mockResolvedValue(undefined),
    sendNow: vi.fn().mockResolvedValue(undefined),
    route: vi.fn().mockReturnValue({ routeNotificationFor: () => 'x', notify: async () => {} }),
    extend: vi.fn(),
  } satisfies NotificationDispatcher
  const container = new Container()
  container.instance(NotificationDispatcherToken, fake)
  Container.setInstance(container)
  return fake
}

const ann: Notifiable = { routeNotificationFor: () => 'ann@example.com' }
const bob: Notifiable = { routeNotificationFor: () => 'bob@example.com' }

test('the statics are the facade: send/sendNow delegate to the bound dispatcher', async () => {
  const dispatcher = bindDispatcher()
  const notification = new WelcomeNotification()
  await Notification.send(ann, notification)
  expect(dispatcher.send).toHaveBeenCalledWith([ann], notification)
  await Notification.sendNow([ann, bob], notification, ['mail'])
  expect(dispatcher.sendNow).toHaveBeenCalledWith([ann, bob], notification, ['mail'])
})

test('Notification.send() accepts a Database Collection of notifiables', async () => {
  const dispatcher = bindDispatcher()
  const notification = new WelcomeNotification()
  await Notification.send(new Collection([ann, bob]), notification)
  expect(dispatcher.send).toHaveBeenCalledWith([ann, bob], notification)
})

test('route() and extend() delegate too', () => {
  const dispatcher = bindDispatcher()
  Notification.route('mail', 'ad-hoc@example.com')
  expect(dispatcher.route).toHaveBeenCalledWith('mail', 'ad-hoc@example.com')
  const factory = () => ({ send: async () => {} })
  Notification.extend('sms', factory)
  expect(dispatcher.extend).toHaveBeenCalledWith('sms', factory)
})

test('swap() replaces the dispatcher in the current container (what a fake uses)', async () => {
  const fake = bindDispatcher()
  const replacement = { ...fake, send: vi.fn().mockResolvedValue(undefined) }
  Notification.swap(replacement)
  await Notification.send(ann, new WelcomeNotification())
  expect(replacement.send).toHaveBeenCalledOnce()
  expect(fake.send).not.toHaveBeenCalled()
})

test('with the Notifications component unregistered, the statics throw NotificationDispatcherUnavailableError', () => {
  expect(() => Notification.send(ann, new WelcomeNotification())).toThrow(NotificationDispatcherUnavailableError)
})
