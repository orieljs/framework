import type { ModelNotFoundError as ModelNotFoundErrorContract, OrielError } from '@orieljs/contracts'

/** Thrown by findOrFail()/firstOrFail() and route model binding. Renders as 404. */
export class ModelNotFoundError extends Error implements ModelNotFoundErrorContract {
  readonly kind = 'ModelNotFound' as const
  readonly status = 404
  override readonly name = 'ModelNotFoundError'

  constructor(
    readonly model: string,
    readonly ids: unknown[] = [],
  ) {
    super(`No query results for model [${model}]${ids.length ? ' ' + ids.map(String).join(', ') : '.'}`)
  }
}

/**
 * Base of every other Database error: a server error (bug or infrastructure failure). The exception handler reports
 * it and renders a 500, hiding the message unless app.debug is on.
 */
export abstract class DatabaseError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
}

/** A failed SQL statement, with the SQL and connection in the message (Laravel's QueryException). */
export class QueryError extends DatabaseError {
  override readonly name = 'QueryError'

  constructor(
    readonly connectionName: string,
    readonly sql: string,
    readonly bindings: readonly unknown[],
    cause: unknown,
  ) {
    super(`${cause instanceof Error ? cause.message : String(cause)} (Connection: ${connectionName}, SQL: ${sql})`, { cause })
  }
}

/** Mass assignment on a model whose `guarded` is ['*'] (Laravel's MassAssignmentException). */
export class MassAssignmentError extends DatabaseError {
  override readonly name = 'MassAssignmentError'
  constructor(readonly model: string, readonly attribute: string) {
    super(`Add [${attribute}] to fillable property to allow mass assignment on [${model}].`)
  }
}

export class RelationNotFoundError extends DatabaseError {
  override readonly name = 'RelationNotFoundError'
  constructor(readonly model: string, readonly relation: string) {
    super(`Call to undefined relationship [${relation}] on model [${model}].`)
  }
}

export class RelationNotLoadedError extends DatabaseError {
  override readonly name = 'RelationNotLoadedError'
  constructor(readonly model: string, readonly relation: string) {
    super(
      `Relation [${relation}] is not loaded on model [${model}]. Eager load it with ${model}.with('${relation}') ` +
        `or await model.load('${relation}'), or query it with model.${relation}().get().`,
    )
  }
}

export class InvalidCastError extends DatabaseError {
  override readonly name = 'InvalidCastError'
  constructor(readonly model: string, readonly column: string, readonly castType: string) {
    super(`Call to undefined cast [${castType}] on column [${column}] in model [${model}].`)
  }
}

/** Bad or missing database configuration (unknown connection, unsupported driver). */
export class DatabaseConfigError extends DatabaseError {
  override readonly name = 'DatabaseConfigError'
}

/** Thrown when an operation needs a feature the model hasn't enabled (e.g. restore() without soft deletes). */
export class LogicError extends DatabaseError {
  override readonly name = 'LogicError'
}
