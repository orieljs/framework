import { HasDatabaseNotifications } from '@orieljs/database'
import * as framework from '@orieljs/framework'
import { Model, Notifiable } from '@orieljs/framework'
import { RoutesNotifications } from '@orieljs/notifications'
import { expect, test } from 'vitest'

class User extends Notifiable(Model) {}

test("the framework's Notifiable is Laravel's: RoutesNotifications plus HasDatabaseNotifications", () => {
  const user = new User()
  for (const method of ['notify', 'notifyNow', 'routeNotificationFor', 'notifications', 'unreadNotifications', 'readNotifications']) {
    expect(typeof (user as unknown as Record<string, unknown>)[method], method).toBe('function')
  }
  expect(framework.RoutesNotifications).toBe(RoutesNotifications)
  expect(framework.HasDatabaseNotifications).toBe(HasDatabaseNotifications)
})

test('the stored notification and its collection come from the database package', async () => {
  const database = await import('@orieljs/database')
  expect(framework.DatabaseNotification).toBe(database.DatabaseNotification)
  expect(framework.DatabaseNotificationCollection).toBe(database.DatabaseNotificationCollection)
  expect(framework.DatabaseNotificationsRelation).toBe(database.DatabaseNotificationsRelation)
  expect(framework).not.toHaveProperty('fetchNotifications')
})
