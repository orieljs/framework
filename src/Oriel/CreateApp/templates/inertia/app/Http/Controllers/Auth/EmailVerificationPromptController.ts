import { inertia, redirect, request, route } from '@orieljs/framework'
import type { User } from '../../../Models/User'
import { Controller } from '../Controller'

export class EmailVerificationPromptController extends Controller {
  /** Show the email verification prompt page. */
  __invoke() {
    return request().user<User>()!.hasVerifiedEmail()
      ? redirect().intended(route('dashboard', undefined, false))
      : inertia('Auth/VerifyEmail', { status: request().session().get<string | undefined>('status') })
  }
}
