/**
 * `env()` returns numeric values as strings, so a config file that writes `rounds: env('BCRYPT_ROUNDS', 12)` (or
 * the argon equivalents) hands the hasher a string. bcryptjs and @node-rs/argon2 both misbehave on a string cost
 * (bcryptjs throws "Invalid salt version"), so every numeric hashing option is coerced with Number() here, with a
 * clear configuration error for anything that doesn't come out finite.
 */
export function coerceOption(name: string, value: unknown, fallback: number): number {
  if (value === undefined || value === null) return fallback
  const coerced = Number(value)
  if (!Number.isFinite(coerced)) {
    throw new Error(`Invalid hashing configuration: [${name}] must be a number, got ${JSON.stringify(value)}.`)
  }
  return coerced
}
