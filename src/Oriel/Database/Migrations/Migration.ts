/**
 * A migration: `export default class extends Migration { async up() { await Schema.create(…) } async down() { … } }`.
 * Files live in database/migrations and run in file-name order. up() and down() are abstract (as in Laravel's
 * stub), so implementing them needs no `override` under noImplicitOverride.
 */
export abstract class Migration {
  /** The connection to run on (default: the default connection). */
  connection: string | undefined = undefined

  /** Wrap up()/down() in a transaction where DDL is transactional (Postgres, SQLite; not MySQL), like Laravel. */
  withinTransaction = true

  abstract up(): Promise<void> | void

  abstract down(): Promise<void> | void
}
