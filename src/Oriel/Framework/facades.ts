import { BusDispatcher, EventDispatcher, FilesystemManager, MailManager, QueueManager } from '@orieljs/contracts'
import { Notification as BaseNotification } from '@orieljs/notifications'
import { facade, type Facade } from '@orieljs/support'
import { BusFake, EventFake, MailFake, NotificationFake, QueueFake, StorageFake } from '@orieljs/testing'

/** Laravel's X::fake() on a facade, typed as the fake's own static. */
type WithFake<F extends (...args: never[]) => unknown> = { fake: (...args: Parameters<F>) => ReturnType<F> }

// The component facades don't know about Testing; the framework adds Laravel's X::fake() on top. Each type is written
// out: inferred, it would be emitted from the contracts' built declarations, where it can come out as `object`.
export const Mail: Facade<MailManager, WithFake<typeof MailFake.fake>> = facade(MailManager, { fake: (...args: Parameters<typeof MailFake.fake>) => MailFake.fake(...args) })
export const Queue: Facade<QueueManager, WithFake<typeof QueueFake.fake>> = facade(QueueManager, { fake: (...args: Parameters<typeof QueueFake.fake>) => QueueFake.fake(...args) })
export const Bus: Facade<BusDispatcher, WithFake<typeof BusFake.fake>> = facade(BusDispatcher, { fake: (...args: Parameters<typeof BusFake.fake>) => BusFake.fake(...args) })
export const Event: Facade<EventDispatcher, WithFake<typeof EventFake.fake>> = facade(EventDispatcher, { fake: (...args: Parameters<typeof EventFake.fake>) => EventFake.fake(...args) })
export const Storage: Facade<FilesystemManager, WithFake<typeof StorageFake.fake>> = facade(FilesystemManager, { fake: (...args: Parameters<typeof StorageFake.fake>) => StorageFake.fake(...args) })

/** The notification base class with Laravel's Notification::fake(). */
export abstract class Notification extends BaseNotification {
  static fake(...args: Parameters<typeof NotificationFake.fake>): ReturnType<typeof NotificationFake.fake> {
    return NotificationFake.fake(...args)
  }
}
