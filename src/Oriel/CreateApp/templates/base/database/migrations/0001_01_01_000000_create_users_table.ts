import { Migration, Schema } from '@orieljs/framework'

export default class extends Migration {
  async up() {
    await Schema.create('users', (t) => {
      t.id()
      t.string('name')
      t.string('email').unique()
      t.timestamp('email_verified_at').nullable()
      t.string('password')
      t.rememberToken()
      t.timestamps()
    })

    await Schema.create('password_reset_tokens', (t) => {
      t.string('email').primary()
      t.string('token')
      t.timestamp('created_at').nullable()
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
    await Schema.dropIfExists('users')
    await Schema.dropIfExists('password_reset_tokens')
    await Schema.dropIfExists('sessions')
  }
}
