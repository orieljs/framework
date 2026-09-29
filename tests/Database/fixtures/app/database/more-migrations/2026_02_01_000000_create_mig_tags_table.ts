import { Migration, Schema } from '@orieljs/database'

export default class extends Migration {
  async up() {
    await Schema.create('mig_tags', (table) => {
      table.id()
      table.string('name')
    })
  }

  async down() {
    await Schema.dropIfExists('mig_tags')
  }
}
