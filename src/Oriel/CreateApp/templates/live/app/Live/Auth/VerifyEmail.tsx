import { Component, request, route } from '@orieljs/framework'
import type { User } from '../../Models/User'
import { throttle } from '../../Support/throttle'
import AuthPage from '../../../resources/views/components/auth-page'
import Logout from '../Actions/Logout'

export default class VerifyEmail extends Component {
  static override layout = 'components.layouts.auth'
  static override title = 'Email verification'

  /** A verified user has nothing to do here: on to the page they asked for, else the dashboard. */
  async mount(): Promise<void> {
    if ((await request().user<User>())!.hasVerifiedEmail()) {
      this.redirect(request().session().pull('url.intended', route('dashboard', undefined, false)))
    }
  }

  /** Send an email verification notification to the user. */
  async sendVerification(): Promise<void> {
    const user = (await request().user<User>())!

    // Six links a minute, counted with the profile page's.
    await throttle(`verification-notification|${user.id}`, 'email')

    if (user.hasVerifiedEmail()) {
      this.redirect(request().session().pull('url.intended', route('dashboard', undefined, false)), { navigate: true })

      return
    }

    await user.sendEmailVerificationNotification()

    request().session().flash('status', 'verification-link-sent')
  }

  /** Log the current user out of the application. */
  async logout(): Promise<void> {
    await Logout.run()

    this.redirect('/')
  }

  render() {
    const error = this.errors.first('email')

    return (
      <AuthPage
        title="Verify email"
        description="Please verify your email address by clicking on the link we just emailed to you."
        status={
          request().session().get('status') === 'verification-link-sent'
            ? 'A new verification link has been sent to the email address you provided during registration.'
            : undefined
        }
      >
        <form class="grid gap-5" o:submit="sendVerification">
          <button type="submit" class="btn w-full" aria-describedby={error ? 'email-error' : undefined}>
            Resend verification email
          </button>
          {error ? (
            <p class="error" id="email-error">
              {error}
            </p>
          ) : null}
        </form>

        <button type="button" class="btn btn-ghost mx-auto" o:click="logout">
          Log out
        </button>
      </AuthPage>
    )
  }
}
