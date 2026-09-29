import { BusDispatcher, EventDispatcher, FilesystemManager, MailManager, QueueManager } from '@orieljs/contracts'
import { Notification as BaseNotification } from '@orieljs/notifications'
import { facade } from '@orieljs/support'
import { BusFake, EventFake, MailFake, NotificationFake, QueueFake, StorageFake } from '@orieljs/testing'

// The component facades don't know about Testing; the framework adds Laravel's X::fake() on top.
export const Mail = facade(MailManager, { fake: (...args: Parameters<typeof MailFake.fake>) => MailFake.fake(...args) })
export const Queue = facade(QueueManager, { fake: (...args: Parameters<typeof QueueFake.fake>) => QueueFake.fake(...args) })
export const Bus = facade(BusDispatcher, { fake: (...args: Parameters<typeof BusFake.fake>) => BusFake.fake(...args) })
export const Event = facade(EventDispatcher, { fake: (...args: Parameters<typeof EventFake.fake>) => EventFake.fake(...args) })
export const Storage = facade(FilesystemManager, { fake: (...args: Parameters<typeof StorageFake.fake>) => StorageFake.fake(...args) })

/** The notification base class with Laravel's Notification::fake(). */
export abstract class Notification extends BaseNotification {
  static fake(...args: Parameters<typeof NotificationFake.fake>): ReturnType<typeof NotificationFake.fake> {
    return NotificationFake.fake(...args)
  }
}
