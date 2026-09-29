/**
 * While eager loading, relation methods are called only to learn the relation's shape, so their per-parent
 * constraints (where post_id = ?) must be skipped (Laravel's Relation::noConstraints()). Relation methods are
 * synchronous, so a counter is enough.
 */
let disabled = 0

export function withoutRelationConstraints<T>(fn: () => T): T {
  disabled++
  try {
    return fn()
  } finally {
    disabled--
  }
}

export const relationConstraintsEnabled = (): boolean => disabled === 0
