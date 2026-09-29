import { Migration, Schema } from '@orieljs/database'

export default class extends Migration {
  async up() {
    await Schema.create('mig_users', (table) => {
      table.id()
      table.string('name')
      table.string('email').unique()
      table.timestamps()
    })
  }

  async down() {
    await Schema.dropIfExists('mig_users')
  }
}
