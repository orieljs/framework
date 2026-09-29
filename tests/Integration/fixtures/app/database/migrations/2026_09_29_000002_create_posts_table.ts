import { Migration, Schema } from '@orieljs/framework'

export default class extends Migration {
  async up() {
    await Schema.create('posts', (t) => {
      t.id()
      t.foreignId('user_id')
      t.string('title')
      t.text('body')
      t.timestamps()
    })
  }

  async down() {
    await Schema.dropIfExists('posts')
  }
}
