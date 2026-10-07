import { __, back, inertia, Password, request } from '@orieljs/framework'
import { Controller } from '../Controller'

export class PasswordResetLinkController extends Controller {
  /** Show the password reset link request page. */
  create() {
    return inertia('Auth/ForgotPassword', {
      status: request().session().get<string | undefined>('status'),
    })
  }

  /** Handle an incoming password reset link request. */
  async store() {
    await request().validate({
      email: 'required|email',
    })

    await Password.sendResetLink(request().only('email'))

    return back().with('status', __('A reset link will be sent if the account exists.'))
  }
}
