import { Component, request, route, TwoFactor, ValidationException } from '@orieljs/framework'
import { throttle } from '../../Support/throttle'
import AuthPage from '../../../resources/views/components/auth-page'
import Field from '../../../resources/views/components/field'

export default class TwoFactorChallenge extends Component {
  static override layout = 'components.layouts.auth'
  static override title = 'Two-factor authentication'

  code = ''
  recovery_code = ''
  /** Asking for a recovery code instead of a code from the app. */
  recovery = false

  /** Switch between a code from the app and a recovery code. */
  toggle(): void {
    this.recovery = !this.recovery
    this.reset('code', 'recovery_code')
    this.resetErrorBag()
  }

  /**
   * Finish logging in with a code from the authenticator app, or a recovery code. Five wrong codes end the login, and
   * the next try goes to log in again.
   */
  async verify(): Promise<void> {
    if ((await TwoFactor.challenge()) === undefined) {
      this.redirect(route('login', undefined, false), { navigate: true })

      return
    }

    // Five codes a minute for the account logging in, from wherever they come (the Inertia kits' two-factor limiter).
    await throttle(`two-factor|${String(request().session().get('login.email', request().ip() ?? ''))}`, this.recovery ? 'recovery_code' : 'code', 5)

    if (!(await TwoFactor.verify(this.recovery ? this.recovery_code : this.code))) {
      this.reset('code', 'recovery_code')

      throw ValidationException.withMessages(
        this.recovery
          ? { recovery_code: 'The provided two-factor recovery code was invalid.' }
          : { code: 'The provided two-factor authentication code was invalid.' },
      )
    }

    request().session().forget('login.email')
    await request().session().regenerate()

    this.redirect(request().session().pull('url.intended', route('dashboard', undefined, false)), { navigate: true })
  }

  render() {
    return (
      <AuthPage
        title={this.recovery ? 'Recovery code' : 'Authentication code'}
        description={
          this.recovery
            ? 'Please confirm access to your account by entering one of your emergency recovery codes.'
            : 'Enter the authentication code provided by your authenticator application.'
        }
      >
        <form class="grid gap-5" o:submit="verify">
          {this.recovery ? (
            <Field id="recovery_code" label="Recovery code" type="text" autocomplete="off" required autofocus error={this.errors.first('recovery_code')} />
          ) : (
            <Field id="code" label="Code" type="text" inputmode="numeric" autocomplete="one-time-code" required autofocus error={this.errors.first('code')} />
          )}

          <button type="submit" class="btn w-full">
            Continue
          </button>

          <button type="button" class="btn btn-ghost mx-auto" o:click="toggle">
            {this.recovery ? 'Use an authentication code' : 'Use a recovery code'}
          </button>
        </form>
      </AuthPage>
    )
  }
}
