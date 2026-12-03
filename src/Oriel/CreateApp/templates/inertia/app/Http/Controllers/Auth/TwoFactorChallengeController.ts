import { inertia, redirect, request, route, TwoFactor, ValidationException } from '@orieljs/framework'
import { Controller } from '../Controller'

export class TwoFactorChallengeController extends Controller {
  /** Show the two-factor challenge page. */
  create() {
    return inertia('Auth/TwoFactorChallenge')
  }

  /**
   * Finish logging in with a code from the authenticator app, or a recovery code. Five wrong codes end the login, and
   * the challenge sends the next try to log in again.
   */
  async store() {
    // Nothing typed in either field (blanks are trimmed away): refused on both, whichever is shown, and not counted.
    if (!request().filled('code') && !request().filled('recovery_code')) {
      throw ValidationException.withMessages({
        code: 'The provided two-factor authentication code was invalid.',
        recovery_code: 'The provided two-factor recovery code was invalid.',
      })
    }

    const recovery = request().filled('recovery_code')

    if (!(await TwoFactor.verify(String(request().input(recovery ? 'recovery_code' : 'code', ''))))) {
      throw ValidationException.withMessages(
        recovery
          ? { recovery_code: 'The provided two-factor recovery code was invalid.' }
          : { code: 'The provided two-factor authentication code was invalid.' },
      )
    }

    request().session().forget('login.email')
    await request().session().regenerate()

    return redirect().intended(route('dashboard', undefined, false))
  }
}
