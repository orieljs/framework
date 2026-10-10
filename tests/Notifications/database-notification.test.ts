import { DatabaseNotification, DatabaseNotificationCollection, Model } from '@orieljs/database'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { describeEachDriver, notificationRow, useNotifyDatabase, type NotifyDatabase } from './support/database'

class NotifyUser extends Model {
  protected override table: string | undefined = 'notify_users'
  protected override guarded: string[] = []
}

describeEachDriver('DatabaseNotification', (driver, config) => {
  let database: NotifyDatabase
  let ann: NotifyUser

  beforeEach(async () => {
    database = await useNotifyDatabase(driver, config(), 'oriel_notify_model')
    ann = await NotifyUser.create({ name: 'Ann', email: 'ann@example.com' })
    await database.db.table('notifications').insert([
      notificationRow('6f1c1d1e-0000-4000-8000-000000000001', { type: 'NotifyUser', id: ann.getKey() }, '2026-10-01 09:00:00', null, { post: 'Hello', count: 2 }),
      notificationRow('6f1c1d1e-0000-4000-8000-000000000002', { type: 'NotifyUser', id: ann.getKey() }, '2026-10-02 09:00:00', '2026-10-03 10:30:00'),
    ])
  })
  afterEach(() => database.close())

  const find = (id: string) => DatabaseNotification.query().findOrFail(`6f1c1d1e-0000-4000-8000-00000000000${id}`)

  test('reads a stored row with its snake_case columns: a string key, data as an object, dates as Date', async () => {
    const unread = await find('1')
    expect(unread.id).toBe('6f1c1d1e-0000-4000-8000-000000000001')
    expect(unread.type).toBe('NewComment')
    expect(unread.data).toEqual({ post: 'Hello', count: 2 })
    expect(unread.read_at).toBeNull()
    expect(unread.created_at).toEqual(new Date('2026-10-01T09:00:00Z'))
    expect((await find('2')).read_at).toEqual(new Date('2026-10-03T10:30:00Z'))
  })

  test('read() and unread()', async () => {
    expect((await find('1')).unread()).toBe(true)
    expect((await find('1')).read()).toBe(false)
    expect((await find('2')).read()).toBe(true)
  })

  test('markAsRead() sets read_at and saves; marking it again keeps the first time', async () => {
    const notification = await find('1')
    await notification.markAsRead()
    expect(notification.read_at).toBeInstanceOf(Date)
    const stored = (await find('1')).read_at
    expect(stored?.getTime()).toBe(notification.read_at?.getTime())
    await (await find('2')).markAsRead()
    expect((await find('2')).read_at).toEqual(new Date('2026-10-03T10:30:00Z'))
  })

  test('markAsUnread() clears read_at and saves', async () => {
    const notification = await find('2')
    await notification.markAsUnread()
    expect(notification.read_at).toBeNull()
    expect((await find('2')).unread()).toBe(true)
  })

  test('the read and unread scopes', async () => {
    expect((await DatabaseNotification.query().unread().get()).map((n) => n.id).all()).toEqual(['6f1c1d1e-0000-4000-8000-000000000001'])
    expect(await DatabaseNotification.query().read().count()).toBe(1)
  })

  test('notifiable() is the model it was sent to', async () => {
    const notifiable = await (await find('1')).notifiable<NotifyUser>().getResults()
    expect(notifiable?.getKey()).toBe(ann.getKey())
  })

  test('toJSON() gives the snake_case shape pages receive', async () => {
    expect((await find('1')).toJSON()).toEqual({
      id: '6f1c1d1e-0000-4000-8000-000000000001',
      type: 'NewComment',
      notifiable_type: 'NotifyUser',
      notifiable_id: ann.getKey(),
      data: { post: 'Hello', count: 2 },
      read_at: null,
      created_at: '2026-10-01T09:00:00.000000Z',
      updated_at: '2026-10-01T09:00:00.000000Z',
    })
  })

  test('a DatabaseNotificationCollection marks every notification as read, then as unread', async () => {
    const all = new DatabaseNotificationCollection(await DatabaseNotification.query().get())
    await all.markAsRead()
    expect(await DatabaseNotification.query().unread().count()).toBe(0)
    expect((await find('2')).read_at).toEqual(new Date('2026-10-03T10:30:00Z'))
    await all.markAsUnread()
    expect(await DatabaseNotification.query().read().count()).toBe(0)
  })
})
