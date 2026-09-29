import { Migration, Schema } from '@orieljs/database'

export default class extends Migration {
  async up() {
    await Schema.create('mig_broken', (table) => {
      table.id()
    })
    throw new Error('half done')
  }

  async down() {
    await Schema.dropIfExists('mig_broken')
  }
}
