import { __, Password, request } from '@orieljs/framework'
import { Controller } from '../Controller'

export class PasswordResetLinkController extends Controller {
  /**
   * Mail a reset link (to /reset-password/{token}?email=..., the client's page). The answer is the same whether or
   * not the account exists.
   */
  async store() {
    await request().validate({
      email: 'required|email',
    })

    await Password.sendResetLink(request().only('email'))

    return { status: __('A reset link will be sent if the account exists.') }
  }
}
