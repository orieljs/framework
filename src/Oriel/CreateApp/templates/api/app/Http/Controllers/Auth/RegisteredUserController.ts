import { Hash, request, response, Rule } from '@orieljs/framework'
import { User } from '../../../Models/User'
import { Controller } from '../Controller'

export class RegisteredUserController extends Controller {
  /**
   * Create the account and issue its first token. (The API kit has no email verification: add the verification
   * routes and `await event(new Registered(user))` here to send the verification mail.)
   */
  async store() {
    const data = await request().validate<{ name: string; email: string; password: string }>({
      name: 'required|string|max:255',
      email: 'required|string|lowercase|email|max:255|unique:users',
      password: ['required', 'confirmed', Rule.password()],
    })

    const user = await User.create({
      name: data.name,
      email: data.email,
      password: await Hash.make(data.password),
    })

    return response().json({ user, token: (await user.createToken('api')).plainTextToken }, 201)
  }
}
