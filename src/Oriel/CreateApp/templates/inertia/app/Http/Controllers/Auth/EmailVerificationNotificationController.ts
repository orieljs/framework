import { back, redirect, request, route } from '@orieljs/framework'
import type { User } from '../../../Models/User'
import { Controller } from '../Controller'

export class EmailVerificationNotificationController extends Controller {
  /** Send a new email verification notification. */
  async store() {
    const user = (await request().user<User>())!

    if (user.hasVerifiedEmail()) {
      return redirect().intended(route('dashboard', undefined, false))
    }

    await user.sendEmailVerificationNotification()

    return back().with('status', 'verification-link-sent')
  }
}
