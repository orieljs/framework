import { randomUUID } from 'node:crypto'
import {
  DatabaseManager as DatabaseManagerToken,
  type DatabaseConnection,
  type ModelInstance,
  type Notifiable,
  type Notification,
  type NotificationChannel,
  type Row,
} from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { DatabaseUnavailableError, NotDatabaseNotifiableError, UnrenderableNotificationDataError } from '../errors'

export const NOTIFICATIONS_TABLE = 'notifications'

export interface DatabaseNotificationRecord {
  readonly id: string
  readonly type: string
  readonly data: Record<string, unknown>
  readonly createdAt: Date
  readonly updatedAt: Date
  readAt: Date | undefined
  markAsRead(): Promise<void>
  markAsUnread(): Promise<void>
}

const ZONELESS_TIMESTAMP = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/

/**
 * Database writes Dates as zoneless UTC (`'2026-09-25 04:30:00'`) and hands them back as strings, so
 * `new Date()` would read such a string as local time; it is parsed as UTC here instead.
 */
export function parseStoredDate(value: unknown): Date {
  if (value instanceof Date) return value
  if (typeof value === 'number') return new Date(value)
  const text = String(value)
  return ZONELESS_TIMESTAMP.test(text) ? new Date(`${text.replace(' ', 'T')}Z`) : new Date(text)
}

function wrapRow(row: Row, db: DatabaseConnection): DatabaseNotificationRecord {
  const record: DatabaseNotificationRecord = {
    id: String(row.id),
    type: String(row.type),
    data: JSON.parse(String(row.data)) as Record<string, unknown>,
    createdAt: parseStoredDate(row.created_at),
    updatedAt: parseStoredDate(row.updated_at),
    readAt: row.read_at ? parseStoredDate(row.read_at) : undefined,
    async markAsRead() {
      if (record.readAt) return
      const now = new Date()
      await db.table(NOTIFICATIONS_TABLE).where('id', record.id).update({ read_at: now, updated_at: now })
      record.readAt = now
    },
    async markAsUnread() {
      if (!record.readAt) return
      await db.table(NOTIFICATIONS_TABLE).where('id', record.id).update({ read_at: null, updated_at: new Date() })
      record.readAt = undefined
    },
  }
  return record
}

function requireDatabase(): DatabaseConnection {
  const container = currentContainer()
  if (!container?.bound(DatabaseManagerToken)) throw new DatabaseUnavailableError()
  return container.make(DatabaseManagerToken).connection()
}

/** notifiable_type + notifiable_id together, never id alone. */
export async function fetchNotifications(
  notifiableType: string,
  notifiableId: unknown,
  filter: 'all' | 'read' | 'unread' = 'all',
): Promise<DatabaseNotificationRecord[]> {
  const db = requireDatabase()
  let query = db
    .table(NOTIFICATIONS_TABLE)
    .where('notifiable_type', notifiableType)
    .where('notifiable_id', notifiableId)
    .orderBy('created_at', 'desc')
  if (filter === 'unread') query = query.whereNull('read_at')
  if (filter === 'read') query = query.whereNotNull('read_at')
  const rows = await query.get()
  return rows.all().map((row) => wrapRow(row, db))
}

export class DatabaseNotificationChannel implements NotificationChannel {
  async send(notifiable: Notifiable, notification: Notification): Promise<void> {
    if (!notification.toDatabase && !notification.toArray) {
      throw new UnrenderableNotificationDataError(notification.constructor.name)
    }
    const data = notification.toDatabase ? notification.toDatabase(notifiable) : notification.toArray!(notifiable)
    const model = notifiable as Partial<ModelInstance>
    if (typeof model.getKey !== 'function') throw new NotDatabaseNotifiableError(notifiable.constructor.name)

    const db = requireDatabase()
    const now = new Date()
    await db.table(NOTIFICATIONS_TABLE).insert({
      id: notification.id ?? randomUUID(),
      type: notification.constructor.name,
      notifiable_type: notifiable.constructor.name,
      notifiable_id: model.getKey(),
      data: JSON.stringify(data),
      read_at: null,
      created_at: now,
      updated_at: now,
    })
  }
}
