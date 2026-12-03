import { Migration, Schema } from '@orieljs/framework'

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
    await Schema.create('sessions', (t) => {
      t.string('id').primary()
      t.foreignId('user_id').nullable().index()
      t.string('ip_address', 45).nullable()
      t.text('user_agent').nullable()
      t.longText('payload')
      t.integer('last_activity').index()
    })
  }

  async down() {
    await Schema.dropIfExists('sessions')
    await Schema.dropIfExists('cache_locks')
    await Schema.dropIfExists('cache')
  }
}
