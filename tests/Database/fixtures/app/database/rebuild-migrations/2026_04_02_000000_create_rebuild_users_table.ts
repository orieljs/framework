import { Migration, Schema } from '@orieljs/database'

export default class extends Migration {
  async up() {
    await Schema.create('rebuild_users', (table) => {
      table.id()
      table.unsignedBigInteger('team_id').nullable()
      table.string('name').index()
      table.string('email').unique()
      table.enum('status', ['active', 'banned']).default('active')
    })
  }

  async down() {
    await Schema.dropIfExists('rebuild_users')
  }
}
