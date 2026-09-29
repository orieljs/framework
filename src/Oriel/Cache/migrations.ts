/**
 * Text for `database/migrations/..._create_cache_table.ts`. Cache does not own migrations — Database does — so
 * this is plain text for the coordinator's Wave-1 C2 skeleton step to copy in, not code Cache compiles against.
 * Mirrors Laravel 11's default cache migration: one file, two tables. `expiration` stays a plain `integer`
 * (int4/int, max 2147483647): DatabaseStore/DatabaseLock's "forever" is a 10-year TTL from now
 * (`FOREVER_SECONDS`), never a fixed epoch sentinel, so it always fits (B8).
 */
export const CACHE_TABLE_MIGRATION = `import { Migration, Schema } from '@orieljs/framework'

export default class extends Migration {
  async up() {
    await Schema.create('cache', (t) => {
      t.string('key').primary()
      t.text('value')
      t.integer('expiration')
    })
    await Schema.create('cache_locks', (t) => {
      t.string('key').primary()
      t.string('owner')
      t.integer('expiration')
    })
  }

  async down() {
    await Schema.dropIfExists('cache_locks')
    await Schema.dropIfExists('cache')
  }
}
`
