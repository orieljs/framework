import { __, Component, event, Hash, Password, PasswordReset, request, route, Rule, Str } from '@orieljs/framework'
import type { User } from '../../Models/User'
import AuthPage from '../../../resources/views/components/auth-page'
import Field from '../../../resources/views/components/field'

export default class ResetPassword extends Component {
  static override layout = 'components.layouts.auth'
  static override title = 'Reset password'
  /** The token comes from the link: the browser can't change it. */
  static override locked = ['token']

  token = ''
  email = ''
  password = ''
  password_confirmation = ''

  /** Mount the component: the token is the route parameter, the email the link's query string. */
  mount({ token }: { token: string }): void {
    this.token = token

    this.email = request().input<string>('email', '')
  }

  /** Reset the password for the given user. */
  async resetPassword(): Promise<void> {
    await this.validate({
      token: ['required'],
      email: ['required', 'string', 'email'],
      password: ['required', 'string', 'confirmed', Rule.password()],
    })

    // Here we will attempt to reset the user's password. If it is successful we
    // will update the password on an actual user model and persist it to the
    // database. Otherwise we will parse the error and return the response.
    const status = await Password.reset(
      { email: this.email, password: this.password, password_confirmation: this.password_confirmation, token: this.token },
      async (user, password) => {
        await (user as User)
          .forceFill({
            password: await Hash.make(password),
            remember_token: Str.random(60),
          })
          .save()

        await event(new PasswordReset(user))
      },
    )

    // If the password was successfully reset, we will redirect the user back to
    // the application's home authenticated view. If there is an error we can
    // redirect them back to where they came from with their error message.
    if (status !== 'passwords.reset') {
      // An unknown email answers like a bad token, so the reset can't reveal whether an account exists.
      this.addError('email', __(status === 'passwords.user' ? 'passwords.token' : status))

      return
    }

    request().session().flash('status', __(status))

    this.redirect(route('login', undefined, false), { navigate: true })
  }

  render() {
    return (
      <AuthPage title="Reset password" description="Please enter your new password below">
        <form class="card grid gap-5" o:submit="resetPassword">
          <Field id="email" label="Email" type="email" autocomplete="email" readonly error={this.errors.first('email')} />

          <Field id="password" label="Password" type="password" autocomplete="new-password" placeholder="Password" autofocus error={this.errors.first('password')} />

          <Field
            id="password_confirmation"
            label="Confirm password"
            type="password"
            autocomplete="new-password"
            placeholder="Confirm password"
            error={this.errors.first('password_confirmation')}
          />

          <button type="submit" class="btn w-full">
            Reset password
          </button>
        </form>
      </AuthPage>
    )
  }
}
