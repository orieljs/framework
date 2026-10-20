import { Migration, Schema } from '@orieljs/database'

export default class extends Migration {
  async up() {
    await Schema.table('rebuild_posts', (table) => {
      table.foreignId('editor_id').nullable().constrained('rebuild_users')
    })
  }

  async down() {
    await Schema.table('rebuild_posts', (table) => {
      table.dropConstrainedForeignId('editor_id')
    })
  }
}
