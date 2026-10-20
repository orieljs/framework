import type { DatabaseNotification as DatabaseNotificationContract } from '@orieljs/contracts'
import type { Builder } from './Builder'
import type { CastDefinition } from './casts'
import { EloquentCollection } from './Collection'
import { HasUuids } from './HasUniqueStringIds'
import { Model } from './Model'
import { MorphMany } from './Relations/MorphMany'
import type { MorphTo } from './Relations/MorphTo'

/**
 * Laravel's DatabaseNotification: one row of the `notifications` table, which the database channel writes. A UUID
 * string key (HasUuids: a malformed id finds nothing without a query, so it is a 404), `data` as an array cast and
 * `read_at` as a datetime. `user.notifications()` returns these, newest first.
 */
export class DatabaseNotification extends HasUuids(Model) implements DatabaseNotificationContract {
  protected override table: string | undefined = 'notifications'
  protected override keyType: 'int' | 'string' = 'string'
  override incrementing = false
  protected override guarded: string[] = []
  protected override casts: Readonly<Record<string, CastDefinition>> = { data: 'array', read_at: 'datetime' }

  declare $attributes?: {
    id: string
    type: string
    notifiable_type: string
    notifiable_id: number | string
    data: Record<string, unknown>
    read_at: Date | null
    created_at: Date | null
    updated_at: Date | null
  }

  declare readonly id: string
  declare readonly type: string
  declare readonly notifiable_type: string
  declare readonly notifiable_id: number | string
  declare readonly data: Record<string, unknown>
  declare read_at: Date | null
  declare readonly created_at: Date | null
  declare readonly updated_at: Date | null

  /** The model the notification was sent to. */
  notifiable<R extends Model = Model>(): MorphTo<R, this> {
    return this.morphTo<R>('notifiable')
  }

  /** Sets read_at to now and saves, unless it is already read. */
  async markAsRead(): Promise<void> {
    if (this.unread()) await this.forceFill({ read_at: this.freshTimestamp() }).save()
  }

  /** Clears read_at and saves, unless it is already unread. */
  async markAsUnread(): Promise<void> {
    if (this.read()) await this.forceFill({ read_at: null }).save()
  }

  read(): boolean {
    return this.read_at !== null && this.read_at !== undefined
  }

  unread(): boolean {
    return !this.read()
  }

  /** Queries of notifications return a DatabaseNotificationCollection (markAsRead() on all of them). */
  override newCollection<T extends Model>(this: T, models: T[] = []): EloquentCollection<T> {
    return new DatabaseNotificationCollection(models as unknown as DatabaseNotification[]) as unknown as EloquentCollection<T>
  }

  /** `query.read()`: only read notifications. */
  static scopeRead(query: Builder<DatabaseNotification>): Builder<DatabaseNotification> {
    return query.whereNotNull('read_at')
  }

  /** `query.unread()`: only unread notifications. */
  static scopeUnread(query: Builder<DatabaseNotification>): Builder<DatabaseNotification> {
    return query.whereNull('read_at')
  }
}

/** Laravel's DatabaseNotificationCollection: what `await user.notifications().get()` returns. */
export class DatabaseNotificationCollection extends EloquentCollection<DatabaseNotification> {
  /** Marks every notification as read (one save each, as in Laravel). */
  async markAsRead(): Promise<void> {
    for (const notification of this.all()) await notification.markAsRead()
  }

  /** Marks every notification as unread. */
  async markAsUnread(): Promise<void> {
    for (const notification of this.all()) await notification.markAsUnread()
  }
}

/**
 * The relation `notifications()`, `readNotifications()` and `unreadNotifications()` return: a morphMany over
 * DatabaseNotification whose results (get(), the loaded relation, eager loads) are DatabaseNotificationCollections.
 * Every builder method works on it: paginate(), count(), update({ read_at }), where(), …
 */
export class DatabaseNotificationsRelation<P extends Model = Model> extends MorphMany<DatabaseNotification, P> {
  override async get(): Promise<DatabaseNotificationCollection> {
    return new DatabaseNotificationCollection(await this.runSelect())
  }

  override async getResults(): Promise<DatabaseNotificationCollection> {
    const key = this.getParentKey()
    return key === null || key === undefined ? new DatabaseNotificationCollection() : this.get()
  }

  override initRelation(models: P[], relation: string): P[] {
    for (const model of models) model.setRelation(relation, new DatabaseNotificationCollection())
    return models
  }

  override match(models: P[], results: DatabaseNotification[], relation: string): P[] {
    const dictionary = this.buildDictionary(results)
    for (const model of models) {
      model.setRelation(relation, new DatabaseNotificationCollection(dictionary.get(String(model.getAttribute(this.localKey))) ?? []))
    }
    return models
  }
}
