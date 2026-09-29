import type { Builder } from './Builder'
import type { Model } from './Model'
import type { Scope } from './Scope'

/**
 * Hides soft-deleted rows: where deleted_at is null. Registered for every model with `softDeletes = true`.
 * Builder.withTrashed()/onlyTrashed()/withoutTrashed() remove or replace it.
 */
export class SoftDeletingScope implements Scope {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  apply(builder: Builder<any>, model: Model): void {
    builder.whereNull(model.getQualifiedDeletedAtColumn())
  }
}
