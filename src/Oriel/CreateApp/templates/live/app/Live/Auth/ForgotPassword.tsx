import { __, Component, Password, request, route } from '@orieljs/framework'
import AuthPage from '../../../resources/views/components/auth-page'
import Field from '../../../resources/views/components/field'
import Status from '../../../resources/views/components/status'
import TextLink from '../../../resources/views/components/text-link'

export default class ForgotPassword extends Component {
  static override layout = 'components.layouts.auth'
  static override title = 'Forgot password'

  email = ''

  /** Send a password reset link to the provided email address. */
  async sendPasswordResetLink(): Promise<void> {
    await this.validate({
      email: ['required', 'string', 'email'],
    })

    await Password.sendResetLink({ email: this.email })

    request().session().flash('status', __('A reset link will be sent if the account exists.'))
  }

  render() {
    return (
      <AuthPage title="Forgot password" description="Enter your email to receive a password reset link">
        <Status message={request().session().get<string | undefined>('status')} />

        <form class="card grid gap-5" o:submit="sendPasswordResetLink">
          <Field id="email" label="Email address" type="email" autocomplete="email" placeholder="email@example.com" autofocus error={this.errors.first('email')} />

          <button type="submit" class="btn w-full">
            Email password reset link
          </button>

          <p class="text-center text-dim">
            Or, return to <TextLink href={route('login', undefined, false)}>log in</TextLink>
          </p>
        </form>
      </AuthPage>
    )
  }
}
