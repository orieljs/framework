export const NOTIFICATIONS_TABLE_MIGRATION = `import { Migration, Schema } from '@orieljs/framework'

export default class extends Migration {
  async up() {
    await Schema.create('notifications', (t) => {
      t.uuid('id').primary()
      t.string('type')
      t.morphs('notifiable')
      t.text('data')
      t.timestamp('read_at').nullable()
      t.timestamps()
    })
  }

  async down() {
    await Schema.dropIfExists('notifications')
  }
}
`
