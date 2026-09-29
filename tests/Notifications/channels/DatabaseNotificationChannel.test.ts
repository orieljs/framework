import { DatabaseManager as DatabaseManagerToken } from '@orieljs/contracts'
import type { Notifiable, Notification } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import {
  DatabaseNotificationChannel,
  DatabaseUnavailableError,
  fetchNotifications,
  NotDatabaseNotifiableError,
  parseStoredDate,
  UnrenderableNotificationDataError,
} from '@orieljs/notifications'
import { afterEach, expect, test } from 'vitest'
import { FakeDatabaseManager } from '../support/FakeDatabase'

function boot(): { db: FakeDatabaseManager } {
  const db = new FakeDatabaseManager()
  const container = new Container()
  container.instance(DatabaseManagerToken, db)
  Container.setInstance(container)
  return { db }
}

afterEach(() => Container.setInstance(undefined))

class User {
  constructor(private key: number) {}
  getKey() {
    return this.key
  }
  routeNotificationFor(): unknown {
    return this
  }
}

test('inserts a row from toDatabase(), keyed by notifiable_type + notifiable_id', async () => {
  const { db } = boot()
  const user = new User(1)
  const notification: Notification = { id: 'note-1', via: () => ['database'], toDatabase: () => ({ text: 'Welcome' }) }
  await new DatabaseNotificationChannel().send(user as unknown as Notifiable, notification)

  const rows = await db.connection().table('notifications').get()
  expect(rows.all()).toEqual([
    expect.objectContaining({
      id: 'note-1',
      type: 'Object',
      notifiable_type: 'User',
      notifiable_id: 1,
      data: JSON.stringify({ text: 'Welcome' }),
      read_at: null,
    }),
  ])
})

test('falls back to toArray() when there is no toDatabase()', async () => {
  const { db } = boot()
  const user = new User(2)
  const notification: Notification = { via: () => ['database'], toArray: () => ({ text: 'Array data' }) }
  await new DatabaseNotificationChannel().send(user as unknown as Notifiable, notification)
  const [row] = (await db.connection().table('notifications').get()).all()
  expect(JSON.parse(String(row?.data))).toEqual({ text: 'Array data' })
})

test('neither toDatabase() nor toArray(): throws UnrenderableNotificationDataError', async () => {
  boot()
  const notification: Notification = { via: () => ['database'] }
  await expect(new DatabaseNotificationChannel().send(new User(1) as unknown as Notifiable, notification)).rejects.toThrow(
    UnrenderableNotificationDataError,
  )
})

test('a notifiable with no getKey() throws NotDatabaseNotifiableError', async () => {
  boot()
  const notification: Notification = { via: () => ['database'], toDatabase: () => ({}) }
  const plain: Notifiable = { routeNotificationFor: () => undefined }
  await expect(new DatabaseNotificationChannel().send(plain, notification)).rejects.toThrow(NotDatabaseNotifiableError)
})

test('with no DatabaseManager bound, throws DatabaseUnavailableError', async () => {
  const notification: Notification = { via: () => ['database'], toDatabase: () => ({}) }
  await expect(new DatabaseNotificationChannel().send(new User(1) as unknown as Notifiable, notification)).rejects.toThrow(
    DatabaseUnavailableError,
  )
})

test('fetchNotifications scopes by both notifiable_type and notifiable_id', async () => {
  const { db } = boot()
  await db.connection().table('notifications').insert({
    id: 'a',
    type: 'N',
    notifiable_type: 'User',
    notifiable_id: 1,
    data: '{}',
    read_at: null,
    created_at: new Date('2026-01-01'),
    updated_at: new Date('2026-01-01'),
  })
  await db.connection().table('notifications').insert({
    id: 'b',
    type: 'N',
    notifiable_type: 'Admin', // same id, different type — must not leak across
    notifiable_id: 1,
    data: '{}',
    read_at: null,
    created_at: new Date('2026-01-01'),
    updated_at: new Date('2026-01-01'),
  })

  const userNotifications = await fetchNotifications('User', 1)
  expect(userNotifications.map((n) => n.id)).toEqual(['a'])
  const adminNotifications = await fetchNotifications('Admin', 1)
  expect(adminNotifications.map((n) => n.id)).toEqual(['b'])
})

test('fetchNotifications orders newest first, and filters read/unread', async () => {
  const { db } = boot()
  const rows = [
    { id: 'old', created: '2026-01-01', readAt: null },
    { id: 'new', created: '2026-02-01', readAt: null },
    { id: 'read', created: '2026-03-01', readAt: new Date('2026-03-02') },
  ]
  for (const r of rows) {
    await db.connection().table('notifications').insert({
      id: r.id,
      type: 'N',
      notifiable_type: 'User',
      notifiable_id: 9,
      data: '{}',
      read_at: r.readAt,
      created_at: new Date(r.created),
      updated_at: new Date(r.created),
    })
  }
  expect((await fetchNotifications('User', 9)).map((n) => n.id)).toEqual(['read', 'new', 'old'])
  expect((await fetchNotifications('User', 9, 'unread')).map((n) => n.id)).toEqual(['new', 'old'])
  expect((await fetchNotifications('User', 9, 'read')).map((n) => n.id)).toEqual(['read'])
})

test('parseStoredDate reads zoneless strings as UTC, whatever the local time zone', () => {
  const originalTz = process.env.TZ
  process.env.TZ = 'Asia/Kolkata'
  try {
    expect(parseStoredDate('2026-09-25 04:30:00').toISOString()).toBe('2026-09-25T04:30:00.000Z')
    expect(parseStoredDate('2026-09-25T04:30:00.123').toISOString()).toBe('2026-09-25T04:30:00.123Z')
    expect(parseStoredDate('2026-09-25T04:30:00+05:30').toISOString()).toBe('2026-09-24T23:00:00.000Z')
    expect(parseStoredDate(0).toISOString()).toBe('1970-01-01T00:00:00.000Z')
    const date = new Date()
    expect(parseStoredDate(date)).toBe(date)
  } finally {
    if (originalTz === undefined) delete process.env.TZ
    else process.env.TZ = originalTz
  }
})

test('records read back from string timestamps (as Database returns them) carry UTC dates', async () => {
  const { db } = boot()
  await db.connection().table('notifications').insert({
    id: 's',
    type: 'N',
    notifiable_type: 'User',
    notifiable_id: 3,
    data: '{}',
    read_at: '2026-09-25 05:00:00',
    created_at: '2026-09-25 04:30:00',
    updated_at: '2026-09-25 04:30:00',
  })
  const [record] = await fetchNotifications('User', 3)
  expect(record?.createdAt.toISOString()).toBe('2026-09-25T04:30:00.000Z')
  expect(record?.readAt?.toISOString()).toBe('2026-09-25T05:00:00.000Z')
})

test('markAsRead()/markAsUnread() update the row and the in-memory record', async () => {
  const { db } = boot()
  await db.connection().table('notifications').insert({
    id: 'x',
    type: 'N',
    notifiable_type: 'User',
    notifiable_id: 1,
    data: '{}',
    read_at: null,
    created_at: new Date(),
    updated_at: new Date(),
  })
  const [record] = await fetchNotifications('User', 1)
  expect(record?.readAt).toBeUndefined()
  await record?.markAsRead()
  expect(record?.readAt).toBeInstanceOf(Date)
  const [row] = (await db.connection().table('notifications').get()).all()
  expect(row?.read_at).toBeInstanceOf(Date)

  await record?.markAsUnread()
  expect(record?.readAt).toBeUndefined()
})
