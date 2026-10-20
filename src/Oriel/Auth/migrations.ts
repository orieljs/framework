/**
 * Migration text for the application skeleton (Auth doesn't own migrations: Database does, and its contract has no
 * migration-path mechanism). Laravel 11's 0001_01_01_000000_create_users_table: users, password_reset_tokens and
 * sessions in one file.
 */
export const USERS_TABLE_MIGRATION = `import { Migration, Schema } from '@orieljs/framework'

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
`

/** Sanctum's create_personal_access_tokens_table, as new apps ship it in database/migrations. */
export const PERSONAL_ACCESS_TOKENS_MIGRATION = `import { Migration, Schema } from '@orieljs/framework'

export default class extends Migration {
  async up() {
    await Schema.create('personal_access_tokens', (t) => {
      t.id()
      t.morphs('tokenable')
      t.string('name')
      t.string('token', 64).unique()
      t.text('abilities').nullable()
      t.timestamp('last_used_at').nullable()
      t.timestamp('expires_at').nullable()
      t.timestamps()
    })
  }

  async down() {
    await Schema.dropIfExists('personal_access_tokens')
  }
}
`
