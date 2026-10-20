import { EmailVerificationRequest, event, redirect, request, route, Verified } from '@orieljs/framework'
import type { User } from '../../../Models/User'
import { Controller } from '../Controller'

export class VerifyEmailController extends Controller {
  /** Mark the authenticated user's email address as verified. */
  async __invoke() {
    await EmailVerificationRequest.validate()
    const user = (await request().user<User>())!

    if (user.hasVerifiedEmail()) {
      return redirect().intended(`${route('dashboard', undefined, false)}?verified=1`)
    }

    if (await user.markEmailAsVerified()) {
      await event(new Verified(user))
    }

    return redirect().intended(`${route('dashboard', undefined, false)}?verified=1`)
  }
}
