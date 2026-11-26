import { __, Auth, inertia, redirect, request, route, ValidationException } from '@orieljs/framework'
import type { User } from '../../../Models/User'
import { Controller } from '../Controller'

export class ConfirmablePasswordController extends Controller {
  /** Show the confirm password page. */
  show() {
    return inertia('Auth/ConfirmPassword')
  }

  /** Confirm the user's password. */
  async store() {
    const user = (await request().user<User>())!

    if (!(await Auth.guard('web').validate({ email: user.email, password: String(request().input('password', '')) }))) {
      throw ValidationException.withMessages({
        password: __('auth.password'),
      })
    }

    request().session().put('auth.password_confirmed_at', Math.floor(Date.now() / 1000))

    return redirect().intended(route('dashboard', undefined, false))
  }
}
