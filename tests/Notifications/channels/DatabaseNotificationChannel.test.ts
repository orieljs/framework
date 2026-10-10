import { DatabaseManager as DatabaseManagerToken } from '@orieljs/contracts'
import type { Notifiable, Notification } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import {
  DatabaseNotificationChannel,
  DatabaseUnavailableError,
  NotDatabaseNotifiableError,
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

test("notifiable_type is the model's morph class (its morph map alias), as the relations read it", async () => {
  const { db } = boot()
  class Member extends User {
    getMorphClass() {
      return 'member'
    }
  }
  await new DatabaseNotificationChannel().send(new Member(4) as unknown as Notifiable, { via: () => ['database'], toArray: () => ({}) })
  const [row] = (await db.connection().table('notifications').get()).all()
  expect(row).toMatchObject({ notifiable_type: 'member', notifiable_id: 4 })
})

test("the row goes to the notifiable's own connection, where its relations read", async () => {
  const { db } = boot()
  const names: Array<string | undefined> = []
  const connection = db.connection.bind(db)
  db.connection = (name?: string) => (names.push(name), connection())
  class TenantUser extends User {
    getConnectionName() {
      return 'tenant'
    }
  }
  await new DatabaseNotificationChannel().send(new TenantUser(5) as unknown as Notifiable, { via: () => ['database'], toArray: () => ({}) })
  await new DatabaseNotificationChannel().send(new User(6) as unknown as Notifiable, { via: () => ['database'], toArray: () => ({}) })
  expect(names).toEqual(['tenant', undefined])
})
