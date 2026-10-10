import { HasDatabaseNotifications, Model, type DatabaseNotificationCollection, type DatabaseNotificationsRelation, type LengthAwarePaginator, type DatabaseNotification } from '@orieljs/database'
import { expectTypeOf, test } from 'vitest'

class User extends HasDatabaseNotifications(Model) {}

test('the relations are typed queries over DatabaseNotification', () => {
  const user = new User()
  expectTypeOf(user.notifications()).toEqualTypeOf<DatabaseNotificationsRelation<User>>()
  expectTypeOf(user.unreadNotifications()).toEqualTypeOf<DatabaseNotificationsRelation<User>>()
  expectTypeOf(user.readNotifications()).toEqualTypeOf<DatabaseNotificationsRelation<User>>()
  expectTypeOf(user.notifications().get()).toEqualTypeOf<Promise<DatabaseNotificationCollection>>()
  expectTypeOf(user.notifications().paginate(10)).toEqualTypeOf<Promise<LengthAwarePaginator<DatabaseNotification>>>()
  expectTypeOf(user.unreadNotifications().count()).toEqualTypeOf<Promise<number>>()
  expectTypeOf(User.query().first()).toEqualTypeOf<Promise<User | undefined>>()
})
