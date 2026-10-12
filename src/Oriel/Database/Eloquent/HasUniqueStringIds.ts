import { Str } from '@orieljs/support'
import type { ModelConstructor } from './HasDatabaseNotifications'

/**
 * Laravel's HasUniqueStringIds, shared by HasUuids and HasUlids: the primary key is a string the model fills on
 * insert, and a value of the wrong shape finds nothing without a query (route model binding, find(), findOrFail()).
 */
function uniqueStringIds<TBase extends ModelConstructor>(Base: TBase, generate: () => string, valid: (value: unknown) => boolean): TBase {
  return class WithUniqueStringIds extends Base {
    override usesUniqueIds(): boolean {
      return true
    }

    override uniqueIds(): string[] {
      return [this.getKeyName()]
    }

    override newUniqueId(): string {
      return generate()
    }

    override isValidUniqueId(value: unknown): boolean {
      return valid(value)
    }

    override getKeyType(): 'int' | 'string' {
      return this.uniqueIds().includes(this.getKeyName()) ? 'string' : super.getKeyType()
    }

    override getIncrementing(): boolean {
      return this.uniqueIds().includes(this.getKeyName()) ? false : super.getIncrementing()
    }
  }
}

/** Laravel's HasUuids: `class Post extends HasUuids(Model) {}` keys new rows with a version 7 UUID. */
export function HasUuids<TBase extends ModelConstructor>(Base: TBase): TBase {
  return uniqueStringIds(Base, () => Str.uuid7(), Str.isUuid)
}

/** Laravel's HasUlids: `class Post extends HasUlids(Model) {}` keys new rows with a lower-case ULID. */
export function HasUlids<TBase extends ModelConstructor>(Base: TBase): TBase {
  return uniqueStringIds(Base, () => Str.ulid().toLowerCase(), Str.isUlid)
}
