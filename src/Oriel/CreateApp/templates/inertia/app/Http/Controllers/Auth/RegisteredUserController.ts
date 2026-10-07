import { Auth, event, Hash, inertia, redirect, Registered, request, Rule } from '@orieljs/framework'
import { User } from '../../../Models/User'
import { Controller } from '../Controller'

export class RegisteredUserController extends Controller {
  /** Show the registration page. */
  create() {
    return inertia('Auth/Register')
  }

  /** Handle an incoming registration request. */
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

    await event(new Registered(user))

    await Auth.login(user)

    return redirect().route('dashboard')
  }
}
