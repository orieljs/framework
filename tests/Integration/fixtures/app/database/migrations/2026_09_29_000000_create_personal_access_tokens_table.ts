import { Migration, Schema } from '@orieljs/framework'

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
