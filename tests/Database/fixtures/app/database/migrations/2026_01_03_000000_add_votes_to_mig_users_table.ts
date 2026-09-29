import { Migration, Schema } from '@orieljs/database'

export default class extends Migration {
  async up() {
    await Schema.table('mig_users', (table) => {
      table.integer('votes').default(0)
    })
  }

  async down() {
    await Schema.table('mig_users', (table) => {
      table.dropColumn('votes')
    })
  }
}
