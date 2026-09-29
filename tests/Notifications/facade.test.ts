import {
  NotificationDispatcher as NotificationDispatcherToken,
  type Notifiable,
  type Notification,
  type NotificationDispatcher,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { NotificationFacade } from '@orieljs/notifications'
import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => Container.setInstance(undefined))

test('NotificationFacade proxies to the resolved NotificationDispatcher', async () => {
  const sendNow = vi.fn().mockResolvedValue(undefined)
  const container = new Container()
  container.instance(NotificationDispatcherToken, { sendNow } as unknown as NotificationDispatcher)
  Container.setInstance(container)

  const ann: Notifiable = { routeNotificationFor: () => 'ann@example.com' }
  const notification: Notification = { via: () => ['mail'] }
  await NotificationFacade.sendNow(ann, notification)
  expect(sendNow).toHaveBeenCalledWith(ann, notification)
})
