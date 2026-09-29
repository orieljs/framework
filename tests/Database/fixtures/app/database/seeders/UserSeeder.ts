import { DB, Seeder } from '@orieljs/database'

export class UserSeeder extends Seeder {
  async run() {
    await DB.table('mig_users').insert([
      { name: 'Taylor', email: 'taylor@example.com' },
      { name: 'Abigail', email: 'abigail@example.com' },
    ])
  }
}
