import { Seeder } from '@orieljs/database'
import { UserSeeder } from './UserSeeder'

export default class DatabaseSeeder extends Seeder {
  async run() {
    await this.call(UserSeeder)
  }
}
