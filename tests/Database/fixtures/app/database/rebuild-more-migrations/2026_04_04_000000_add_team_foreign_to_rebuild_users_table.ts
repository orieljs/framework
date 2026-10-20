import { Migration, Schema } from '@orieljs/database'

export default class extends Migration {
  async up() {
    await Schema.table('rebuild_users', (table) => {
      table.foreign('team_id').references('id').on('rebuild_teams').nullOnDelete()
    })
  }

  async down() {
    await Schema.table('rebuild_users', (table) => {
      table.dropForeign(['team_id'])
    })
  }
}
