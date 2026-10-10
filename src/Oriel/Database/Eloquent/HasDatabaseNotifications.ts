import { DatabaseNotification, DatabaseNotificationsRelation } from './DatabaseNotification'
import type { Model } from './Model'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ModelConstructor = new (...args: any[]) => Model

/** What HasDatabaseNotifications adds to a model. */
export interface HasDatabaseNotificationsModel extends Model {
  /** The model's notifications, newest first: morphMany(DatabaseNotification, 'notifiable').latest(). */
  notifications(): DatabaseNotificationsRelation<this>
  /** The read ones (read_at set). */
  readNotifications(): DatabaseNotificationsRelation<this>
  /** The unread ones (read_at null). */
  unreadNotifications(): DatabaseNotificationsRelation<this>
}

/**
 * Laravel's HasDatabaseNotifications: the notifications the database channel stored for this model, as queries.
 * `class User extends HasDatabaseNotifications(Model) {}`; apps get it through `Notifiable`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function HasDatabaseNotifications<TBase extends ModelConstructor>(Base: TBase): TBase & (new (...args: any[]) => HasDatabaseNotificationsModel) {
  class WithDatabaseNotifications extends Base implements HasDatabaseNotificationsModel {
    notifications(): DatabaseNotificationsRelation<this> {
      const related = this.newRelatedInstance(DatabaseNotification)
      return new DatabaseNotificationsRelation<this>(
        related,
        this,
        related.qualifyColumn('notifiable_type'),
        related.qualifyColumn('notifiable_id'),
        this.getKeyName(),
      ).latest()
    }

    readNotifications(): DatabaseNotificationsRelation<this> {
      return this.notifications().whereNotNull('read_at')
    }

    unreadNotifications(): DatabaseNotificationsRelation<this> {
      return this.notifications().whereNull('read_at')
    }
  }
  return WithDatabaseNotifications
}
