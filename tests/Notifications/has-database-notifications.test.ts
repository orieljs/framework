import { DatabaseNotification, DatabaseNotificationCollection, HasDatabaseNotifications, Model, Relation } from '@orieljs/database'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { describeEachDriver, notificationRow, useNotifyDatabase, type NotifyDatabase } from './support/database'

class NotifyUser extends HasDatabaseNotifications(Model) {
  protected override table: string | undefined = 'notify_users'
  protected override guarded: string[] = []
}

/** Another model with the same keys: its notifications must never show up as a user's. */
class NotifyTeam extends HasDatabaseNotifications(Model) {
  protected override table: string | undefined = 'notify_users'
  protected override guarded: string[] = []
}

const uuid = (n: number) => `6f1c1d1e-0000-4000-8000-${String(n).padStart(12, '0')}`
const ids = (notifications: Iterable<DatabaseNotification>) => [...notifications].map((n) => n.id)

describeEachDriver('HasDatabaseNotifications', (driver, config) => {
  let database: NotifyDatabase
  let ann: NotifyUser
  let bob: NotifyUser

  beforeEach(async () => {
    database = await useNotifyDatabase(driver, config(), 'oriel_notify_relation')
    ann = await NotifyUser.create({ name: 'Ann', email: 'ann@example.com' })
    bob = await NotifyUser.create({ name: 'Bob', email: 'bob@example.com' })
    const annRow = { type: 'NotifyUser', id: ann.getKey() }
    await database.db.table('notifications').insert([
      notificationRow(uuid(1), annRow, '2026-10-01 09:00:00'),
      notificationRow(uuid(2), annRow, '2026-10-03 09:00:00', '2026-10-03 10:00:00'),
      notificationRow(uuid(3), annRow, '2026-10-02 09:00:00'),
      notificationRow(uuid(4), { type: 'NotifyUser', id: bob.getKey() }, '2026-10-04 09:00:00'),
      notificationRow(uuid(5), { type: 'NotifyTeam', id: ann.getKey() }, '2026-10-05 09:00:00'),
    ])
  })
  afterEach(async () => {
    Relation.morphMap({}, false)
    await database.close()
  })

  test("notifications() are the model's own (type and id), newest first, as a DatabaseNotificationCollection", async () => {
    const all = await ann.notifications().get()
    expect(all).toBeInstanceOf(DatabaseNotificationCollection)
    expect(ids(all)).toEqual([uuid(2), uuid(3), uuid(1)])
    expect(ids(await bob.notifications().get())).toEqual([uuid(4)])
    expect(ids(await new NotifyTeam().forceFill({ id: ann.getKey() }).notifications().get())).toEqual([uuid(5)])
  })

  test('unreadNotifications() and readNotifications()', async () => {
    expect(ids(await ann.unreadNotifications().get())).toEqual([uuid(3), uuid(1)])
    expect(ids(await ann.readNotifications().get())).toEqual([uuid(2)])
  })

  test('the relations are queries: count(), paginate(), where()', async () => {
    expect(await ann.unreadNotifications().count()).toBe(2)
    expect(await ann.notifications().count()).toBe(3)
    const page = await ann.notifications().paginate(2, ['*'], 'page', 2)
    expect(page.total()).toBe(3)
    expect(page.lastPage()).toBe(2)
    expect(ids(page.items())).toEqual([uuid(1)])
    expect(await ann.notifications().where('type', 'NewComment').count()).toBe(3)
  })

  test('"Mark all as read": update({ read_at }) on the unread relation, and markAsRead() on its collection', async () => {
    const now = new Date('2026-10-08T12:00:00Z')
    expect(await ann.unreadNotifications().update({ read_at: now })).toBe(2)
    expect(await ann.unreadNotifications().count()).toBe(0)
    expect(await bob.unreadNotifications().count()).toBe(1)
    expect((await ann.notifications().get()).all().map((n) => n.read_at?.toISOString())).toEqual([
      '2026-10-03T10:00:00.000Z',
      '2026-10-08T12:00:00.000Z',
      '2026-10-08T12:00:00.000Z',
    ])
    await (await bob.unreadNotifications().get()).markAsRead()
    expect(await bob.unreadNotifications().count()).toBe(0)
  })

  test('eager loading gives each model its own DatabaseNotificationCollection', async () => {
    const users = await NotifyUser.query().with('unreadNotifications').orderBy('id').get()
    const [first, second] = users.all()
    expect(first!.getRelation('unreadNotifications')).toBeInstanceOf(DatabaseNotificationCollection)
    expect(ids(first!.getRelation('unreadNotifications') as DatabaseNotificationCollection)).toEqual([uuid(3), uuid(1)])
    expect(ids(second!.getRelation('unreadNotifications') as DatabaseNotificationCollection)).toEqual([uuid(4)])
  })

  test('with a morph map the relation reads the alias', async () => {
    Relation.morphMap({ user: NotifyUser })
    await database.db.table('notifications').insert(notificationRow(uuid(6), { type: 'user', id: ann.getKey() }, '2026-10-06 09:00:00'))
    expect(ids(await ann.notifications().get())).toEqual([uuid(6)])
  })

  test('an unsaved model has no notifications', async () => {
    expect((await new NotifyUser().notifications().getResults()).count()).toBe(0)
  })
})
