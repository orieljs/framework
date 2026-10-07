import { randomBytes } from 'node:crypto'
import { __, event, Hash, inertia, Password, PasswordReset, redirect, request, Rule, ValidationException } from '@orieljs/framework'
import type { User } from '../../../Models/User'
import { Controller } from '../Controller'

export class NewPasswordController extends Controller {
  /** Show the password reset page. */
  create(token: string) {
    return inertia('Auth/ResetPassword', {
      email: request().input<string>('email', ''),
      token,
    })
  }

  /** Handle an incoming new password request. */
  async store() {
    await request().validate({
      token: 'required',
      email: 'required|email',
      password: ['required', 'confirmed', Rule.password()],
    })

    // Here we will attempt to reset the user's password. If it is successful we
    // will update the password on an actual user model and persist it to the
    // database. Otherwise we will parse the error and return the response.
    const status = await Password.reset(
      request().only('email', 'password', 'password_confirmation', 'token'),
      async (user, password) => {
        await (user as User)
          .forceFill({
            password: await Hash.make(password),
            remember_token: randomBytes(30).toString('hex'),
          })
          .save()

        await event(new PasswordReset(user))
      },
    )

    // If the password was successfully reset, we will redirect the user back to
    // the application's home authenticated view. If there is an error we can
    // redirect them back to where they came from with their error message.
    if (status === 'passwords.reset') {
      return redirect().route('login').with('status', __(status))
    }

    // An unknown email answers like a bad token, so the reset can't reveal whether an account exists.
    throw ValidationException.withMessages({ email: [__(status === 'passwords.user' ? 'passwords.token' : status)] })
  }
}
