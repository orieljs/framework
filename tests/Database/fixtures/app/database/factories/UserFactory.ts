import { fake, Factory } from '@orieljs/database'
import { User } from '../../app/Models/User'

export default class UserFactory extends Factory<User> {
  model = User

  definition() {
    return {
      name: fake().name(),
      email: fake().unique().safeEmail(),
      is_admin: false,
    }
  }

  /** A custom state, like Laravel's unverified(). */
  admin() {
    return this.state({ is_admin: true })
  }
}
