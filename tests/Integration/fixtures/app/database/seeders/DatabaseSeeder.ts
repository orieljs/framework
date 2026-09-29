import { Hash, Seeder } from '@orieljs/framework'
import { User } from '../../app/Models/User'

export default class DatabaseSeeder extends Seeder {
  async run(): Promise<void> {
    await User.create({ name: 'Seeded', email: 'seeded@example.com', password: await Hash.make('secret') })
  }
}
