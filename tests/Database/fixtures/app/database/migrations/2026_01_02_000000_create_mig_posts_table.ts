import { Migration, Schema } from '@orieljs/database'

export default class extends Migration {
  async up() {
    await Schema.create('mig_posts', (table) => {
      table.id()
      table.foreignId('user_id').constrained('mig_users').cascadeOnDelete()
      table.string('title')
      table.timestamps()
    })
  }

  async down() {
    await Schema.dropIfExists('mig_posts')
  }
}
