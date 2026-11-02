/** The migration `two-factor:install` writes: the four two-factor columns on `users`. */
export const TWO_FACTOR_COLUMNS_MIGRATION = `import { Migration, Schema } from '@orieljs/framework'

export default class extends Migration {
  async up() {
    await Schema.table('users', (t) => {
      t.text('two_factor_secret').nullable()
      t.text('two_factor_recovery_codes').nullable()
      t.timestamp('two_factor_confirmed_at').nullable()
      t.string('two_factor_method', 10).nullable()
    })
  }

  async down() {
    await Schema.table('users', (t) => {
      t.dropColumn('two_factor_secret', 'two_factor_recovery_codes', 'two_factor_confirmed_at', 'two_factor_method')
    })
  }
}
`
