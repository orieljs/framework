import { request, response } from '@orieljs/framework'
import type { User } from '../../../Models/User'
import { LoginRequest } from '../../Requests/Auth/LoginRequest'
import { Controller } from '../Controller'

export class AuthenticatedSessionController extends Controller {
  /** Check the credentials and issue a personal access token. */
  async store() {
    await LoginRequest.validate()
    const user = await new LoginRequest().authenticate()

    return { token: (await user.createToken('api')).plainTextToken }
  }

  /** Revoke the token the request was made with. */
  async destroy() {
    await request().user<User>()!.currentAccessToken()?.delete()

    return response().noContent()
  }
}
