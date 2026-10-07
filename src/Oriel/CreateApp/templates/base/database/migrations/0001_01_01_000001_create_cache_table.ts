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
  }

  async down() {
    await Schema.dropIfExists('cache_locks')
    await Schema.dropIfExists('cache')
  }
}
