import { DatabaseManager, NotificationDispatcher as NotificationDispatcherToken, type Notifiable as NotifiableContract } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { DatabaseManagerImpl, Model, Relation } from '@orieljs/database'
import { Notifiable } from '@orieljs/framework'
import { DatabaseNotificationChannel, Dispatcher, Notification } from '@orieljs/notifications'
import { afterEach, beforeEach, expect, test } from 'vitest'

class NewComment extends Notification {
  constructor(readonly body: string) {
    super()
  }
  via(_notifiable: NotifiableContract): string[] {
    return ['database']
  }
  toArray(_notifiable: NotifiableContract): Record<string, unknown> {
    return { body: this.body }
  }
}

class NotifyMember extends Notifiable(Model) {
  protected override table: string | undefined = 'notify_users'
  protected override guarded: string[] = []
}

class TenantMember extends Notifiable(Model) {
  protected override table: string | undefined = 'notify_users'
  protected override guarded: string[] = []
  protected override connection: string | undefined = 'tenant'
}

let db: DatabaseManagerImpl

beforeEach(async () => {
  db = new DatabaseManagerImpl({
    default: 'sqlite',
    connections: { sqlite: { driver: 'sqlite', database: ':memory:' }, tenant: { driver: 'sqlite', database: ':memory:' } },
  })
  for (const name of ['sqlite', 'tenant']) {
    const schema = db.connection(name).getSchemaBuilder()
    await schema.create('notify_users', (t) => {
      t.id()
      t.string('name')
      t.timestamps()
    })
    await schema.create('notifications', (t) => {
      t.uuid('id').primary()
      t.string('type')
      t.morphs('notifiable')
      t.text('data')
      t.timestamp('read_at').nullable()
      t.timestamps()
    })
  }
  const container = new Container()
  container.instance(DatabaseManager, db)
  const dispatcher = new Dispatcher(container)
  dispatcher.extend('database', () => new DatabaseNotificationChannel())
  container.instance(NotificationDispatcherToken, dispatcher)
  Container.setInstance(container)
})

afterEach(async () => {
  Relation.morphMap({}, false)
  Model.clearBootedModels()
  Container.setInstance(undefined)
  await db.disconnectAll()
})

test('user.notify() stores the notification where user.notifications() reads it', async () => {
  const ann = await NotifyMember.create({ name: 'Ann' })
  await ann.notify(new NewComment('Nice post'))
  expect(await ann.unreadNotifications().count()).toBe(1)
  const [stored] = (await ann.notifications().get()).all()
  expect([stored!.type, stored!.data, stored!.read_at]).toEqual(['NewComment', { body: 'Nice post' }, null])
  expect(stored!.created_at).toBeInstanceOf(Date)
  await stored!.markAsRead()
  expect(await ann.unreadNotifications().count()).toBe(0)
})

test('under a morph map the channel writes the alias, and the relation finds it', async () => {
  Relation.morphMap({ member: NotifyMember })
  const ann = await NotifyMember.create({ name: 'Ann' })
  await ann.notify(new NewComment('Hi'))
  expect(await db.table('notifications').value('notifiable_type')).toBe('member')
  expect(await ann.notifications().count()).toBe(1)
})

test("a model on another connection gets its notifications stored on that connection", async () => {
  const ann = await TenantMember.create({ name: 'Ann' })
  await ann.notify(new NewComment('Hi'))
  expect(await db.connection('tenant').table('notifications').count()).toBe(1)
  expect(await db.connection('sqlite').table('notifications').count()).toBe(0)
  expect(await ann.notifications().count()).toBe(1)
})
