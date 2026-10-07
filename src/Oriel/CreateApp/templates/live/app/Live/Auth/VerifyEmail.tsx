import { Component, request, route } from '@orieljs/framework'
import type { User } from '../../Models/User'
import AuthPage from '../../../resources/views/components/auth-page'
import Status from '../../../resources/views/components/status'
import Logout from '../Actions/Logout'

export default class VerifyEmail extends Component {
  static override layout = 'components.layouts.auth'
  static override title = 'Email verification'

  /** A verified user has nothing to do here: on to the page they asked for, else the dashboard. */
  mount(): void {
    if (request().user<User>()!.hasVerifiedEmail()) {
      this.redirect(request().session().pull('url.intended', route('dashboard', undefined, false)))
    }
  }

  /** Send an email verification notification to the user. */
  async sendVerification(): Promise<void> {
    const user = request().user<User>()!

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
    return (
      <AuthPage title="Verify email" description="Please verify your email address by clicking on the link we just emailed to you.">
        {request().session().get('status') === 'verification-link-sent' ? (
          <Status message="A new verification link has been sent to the email address you provided during registration." />
        ) : null}

        <form class="card grid gap-5" o:submit="sendVerification">
          <button type="submit" class="btn w-full">
            Resend verification email
          </button>
        </form>

        <button type="button" class="btn btn-secondary mx-auto" o:click="logout">
          Log out
        </button>
      </AuthPage>
    )
  }
}
