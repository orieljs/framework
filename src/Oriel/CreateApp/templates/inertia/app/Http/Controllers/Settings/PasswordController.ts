import { back, Hash, inertia, request, Rule } from '@orieljs/framework'
import type { User } from '../../../Models/User'
import { Controller } from '../Controller'

export class PasswordController extends Controller {
  /** Show the user's password settings page. */
  edit() {
    return inertia('Settings/Password')
  }

  /** Update the user's password. */
  async update() {
    const validated = await request().validate({
      current_password: ['required', 'current_password'],
      password: ['required', Rule.password(), 'confirmed'],
    })

    const user = (await request().user<User>())!

    await user.update({ password: await Hash.make(validated.password) })

    return back()
  }
}
