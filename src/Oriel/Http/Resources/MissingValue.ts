/**
 * Laravel's MissingValue: what when(), whenLoaded() and their kin give when their condition fails. A key holding one
 * is left out of the resource's JSON.
 */
export class MissingValue {
  readonly #missing = true

  /** Laravel's isMissing(). */
  isMissing(): boolean {
    return this.#missing
  }
}

/** Whether a value is a MissingValue. */
export const isMissing = (value: unknown): value is MissingValue => value instanceof MissingValue
