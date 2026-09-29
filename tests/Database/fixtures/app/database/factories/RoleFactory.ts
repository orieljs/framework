import { fake, Factory } from '@orieljs/database'
import { Role } from '../../app/Models/Role'

export default class RoleFactory extends Factory<Role> {
  model = Role

  definition() {
    return { name: fake().unique().word() }
  }
}
