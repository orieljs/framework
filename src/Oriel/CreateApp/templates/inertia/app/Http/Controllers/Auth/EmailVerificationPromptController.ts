import { inertia, redirect, request, route } from '@orieljs/framework'
import type { User } from '../../../Models/User'
import { Controller } from '../Controller'

export class EmailVerificationPromptController extends Controller {
  /** Show the email verification prompt page. */
  async __invoke() {
    const user = (await request().user<User>())!

    return user.hasVerifiedEmail()
      ? redirect().intended(route('dashboard', undefined, false))
      : inertia('Auth/VerifyEmail', { status: request().session().get<string | undefined>('status') })
  }
}
