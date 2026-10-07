import { randomBytes } from 'node:crypto'
import { __, event, Hash, Password, PasswordReset, request, Rule, ValidationException } from '@orieljs/framework'
import type { User } from '../../../Models/User'
import { Controller } from '../Controller'

export class NewPasswordController extends Controller {
  /** Reset the password with the token from the reset mail, and revoke every token of the user. */
  async store() {
    await request().validate({
      token: 'required',
      email: 'required|email',
      password: ['required', 'confirmed', Rule.password()],
    })

    const status = await Password.reset(
      request().only('email', 'password', 'password_confirmation', 'token'),
      async (user, password) => {
        const account = user as User
        await account
          .forceFill({
            password: await Hash.make(password),
            remember_token: randomBytes(30).toString('hex'),
          })
          .save()

        for (const token of await account.tokens()) await token.delete()

        await event(new PasswordReset(user))
      },
    )

    if (status !== 'passwords.reset') {
      // An unknown email answers like a bad token, so the reset can't reveal whether an account exists.
      throw ValidationException.withMessages({ email: [__(status === 'passwords.user' ? 'passwords.token' : status)] })
    }

    return { status: __(status) }
  }
}
