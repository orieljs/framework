import { DB, Migration, Schema } from '@orieljs/database'

export default class extends Migration {
  async up() {
    await Schema.create('rebuild_orphans', (table) => {
      table.id()
      table.foreignId('user_id').constrained('rebuild_users')
    })
    await DB.table('rebuild_orphans').insert({ user_id: 999 })
  }

  async down() {
    await Schema.dropIfExists('rebuild_orphans')
  }
}
