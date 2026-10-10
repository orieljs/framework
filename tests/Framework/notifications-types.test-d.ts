import { AuthenticatableModel, Authorizable, HasApiTokens, Model, Notifiable, type DatabaseNotificationCollection, type DatabaseNotificationsRelation } from '@orieljs/framework'
import type { DatabaseNotification as DatabaseNotificationContract } from '@orieljs/framework/contracts'
import { expectTypeOf, test } from 'vitest'

class User extends HasApiTokens(Notifiable(Authorizable(AuthenticatableModel(Model)))) {}

test("the kits' User has the relations, can(), notify() and the model statics", () => {
  const user = new User()
  expectTypeOf(user.notifications()).toEqualTypeOf<DatabaseNotificationsRelation<User>>()
  expectTypeOf(user.unreadNotifications().get()).toEqualTypeOf<Promise<DatabaseNotificationCollection>>()
  expectTypeOf((null as unknown as DatabaseNotificationCollection).first()).toMatchTypeOf<DatabaseNotificationContract | undefined>()
  expectTypeOf(user.can).toBeFunction()
  expectTypeOf(user.can('update', {})).toEqualTypeOf<Promise<boolean>>()
  expectTypeOf(user.notify).toBeFunction()
  expectTypeOf(User.query().first()).toEqualTypeOf<Promise<User | undefined>>()
})
