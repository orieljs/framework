import { DB, Migration } from '@orieljs/database'

export default class extends Migration {
  override withinTransaction = false

  async up() {
    await DB.table('rebuild_users').where('id', 1).delete()
  }

  async down() {
    // The deleted user isn't restored.
  }
}
