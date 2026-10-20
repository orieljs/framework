import { Migration, Schema } from '@orieljs/database'

export default class extends Migration {
  async up() {
    await Schema.create('rebuild_teams', (table) => {
      table.id()
      table.string('name')
    })
  }

  async down() {
    await Schema.dropIfExists('rebuild_teams')
  }
}
