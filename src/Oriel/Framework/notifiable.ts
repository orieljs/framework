import { HasDatabaseNotifications, type ModelConstructor } from '@orieljs/database'
import { RoutesNotifications } from '@orieljs/notifications'

/**
 * Laravel's Notifiable trait: RoutesNotifications (notify(), notifyNow(), routeNotificationFor()) and
 * HasDatabaseNotifications (notifications(), unreadNotifications(), readNotifications()).
 * `class User extends Notifiable(AuthenticatableModel(Model)) {}`.
 */
export function Notifiable<TBase extends ModelConstructor>(Base: TBase) {
  return RoutesNotifications(HasDatabaseNotifications(Base))
}
