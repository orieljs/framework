import { Seeder } from '@orieljs/framework'
import { User } from '../../app/Models/User'

export default class DatabaseSeeder extends Seeder {
  async run(): Promise<void> {
    await User.factory().create({
      name: 'Test User',
      email: 'test@example.com',
    })
  }
}
