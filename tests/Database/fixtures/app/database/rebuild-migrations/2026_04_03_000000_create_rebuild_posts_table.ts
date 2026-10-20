import { Migration, Schema } from '@orieljs/database'

export default class extends Migration {
  async up() {
    await Schema.create('rebuild_posts', (table) => {
      table.id()
      table.foreignId('user_id').constrained('rebuild_users').cascadeOnDelete()
      table.string('title')
    })
  }

  async down() {
    await Schema.dropIfExists('rebuild_posts')
  }
}
