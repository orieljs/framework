import { __, Auth, Component, request, route, ValidationException } from '@orieljs/framework'
import type { User } from '../../Models/User'
import { throttle } from '../../Support/throttle'
import AuthPage from '../../../resources/views/components/auth-page'
import Field from '../../../resources/views/components/field'

export default class ConfirmPassword extends Component {
  static override layout = 'components.layouts.auth'
  static override title = 'Confirm password'

  password = ''

  /** Confirm the current user's password. */
  async confirmPassword(): Promise<void> {
    const user = (await request().user<User>())!

    await throttle(`confirm-password|${user.id}`, 'password')

    await this.validate({
      password: ['required', 'string'],
    })

    if (!(await Auth.guard('web').validate({ email: user.email, password: this.password }))) {
      this.reset('password')

      throw ValidationException.withMessages({
        password: __('auth.password'),
      })
    }

    request().session().put('auth.password_confirmed_at', Math.floor(Date.now() / 1000))

    this.redirect(request().session().pull('url.intended', route('dashboard', undefined, false)), { navigate: true })
  }

  render() {
    return (
      <AuthPage title="Confirm your password" description="This is a secure area of the application. Please confirm your password before continuing.">
        <form class="grid gap-5" o:submit="confirmPassword">
          <Field id="password" label="Password" type="password" autocomplete="current-password" placeholder="Password" required autofocus error={this.errors.first('password')} />

          <button type="submit" class="btn w-full">
            Confirm password
          </button>
        </form>
      </AuthPage>
    )
  }
}
