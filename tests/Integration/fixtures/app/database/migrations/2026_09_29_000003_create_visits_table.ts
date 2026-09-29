import { Migration, Schema } from '@orieljs/framework'

export default class extends Migration {
  async up() {
    await Schema.create('visits', (t) => {
      t.id()
      t.string('path')
      t.timestamps()
    })
  }

  async down() {
    await Schema.dropIfExists('visits')
  }
}
