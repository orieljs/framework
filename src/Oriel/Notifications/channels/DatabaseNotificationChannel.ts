import { randomUUID } from 'node:crypto'
import {
  DatabaseManager as DatabaseManagerToken,
  type DatabaseConnection,
  type ModelInstance,
  type Notifiable,
  type Notification,
  type NotificationChannel,
} from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { DatabaseUnavailableError, NotDatabaseNotifiableError, UnrenderableNotificationDataError } from '../errors'

export const NOTIFICATIONS_TABLE = 'notifications'

/** What the channel reads from a model notifiable: ModelInstance, plus Database's connection name when it has one. */
type StoredNotifiable = Partial<ModelInstance> & { getConnectionName?(): string | undefined }

function requireDatabase(connection: string | undefined): DatabaseConnection {
  const container = currentContainer()
  if (!container?.bound(DatabaseManagerToken)) throw new DatabaseUnavailableError()
  return container.make(DatabaseManagerToken).connection(connection)
}

/**
 * Laravel's DatabaseChannel: one row in `notifications` per notifiable, with what toDatabase() (or toArray())
 * returns as JSON. The row is keyed as `user.notifications()` reads it: `notifiable_type` is the model's morph class
 * (its morph map alias, else its class name) and it goes to the model's own connection.
 */
export class DatabaseNotificationChannel implements NotificationChannel {
  async send(notifiable: Notifiable, notification: Notification): Promise<void> {
    if (!notification.toDatabase && !notification.toArray) {
      throw new UnrenderableNotificationDataError(notification.constructor.name)
    }
    const data = notification.toDatabase ? notification.toDatabase(notifiable) : notification.toArray!(notifiable)
    const model = notifiable as StoredNotifiable
    if (typeof model.getKey !== 'function') throw new NotDatabaseNotifiableError(notifiable.constructor.name)

    const db = requireDatabase(typeof model.getConnectionName === 'function' ? model.getConnectionName() : undefined)
    const now = new Date()
    await db.table(NOTIFICATIONS_TABLE).insert({
      id: notification.id ?? randomUUID(),
      type: notification.constructor.name,
      notifiable_type: typeof model.getMorphClass === 'function' ? model.getMorphClass() : notifiable.constructor.name,
      notifiable_id: model.getKey(),
      data: JSON.stringify(data),
      read_at: null,
      created_at: now,
      updated_at: now,
    })
  }
}
