import { Hash, redirect, request, view } from '@orieljs/framework'
import { User } from '../../Models/User'
import { Controller } from './Controller'

export class UserController extends Controller {
  async show(id: string) {
    return view('user.profile', { user: await User.findOrFail(id) })
  }

  async store() {
    await User.create({
      name: request().string('name').toString(),
      email: request().string('email').toString(),
      password: await Hash.make(request().string('password').toString()),
    })

    return redirect('/users')
  }

  async update(id: string) {
    const user = await User.findOrFail(id)
    await user.update({ name: request().string('name').toString() })

    return redirect('/users')
  }
}
