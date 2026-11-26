import { Auth, Inertia, inertia, redirect, request, Route, route } from '@orieljs/framework'
import { LoginRequest } from '../../Requests/Auth/LoginRequest'
import { Controller } from '../Controller'

export class AuthenticatedSessionController extends Controller {
  /** Show the login page. */
  create() {
    return inertia('Auth/Login', {
      canResetPassword: Route.has('password.request'),
      status: request().session().get<string | undefined>('status'),
    })
  }

  /** Handle an incoming authentication request. */
  async store() {
    await LoginRequest.validate()

    if ((await new LoginRequest().authenticate()) === 'challenge') {
      return redirect().route('two-factor.login')
    }

    await request().session().regenerate()

    return redirect().intended(route('dashboard', undefined, false))
  }

  /** Destroy an authenticated session. */
  async destroy() {
    await Auth.logout()

    await request().session().invalidate()
    request().session().regenerateToken()

    return Inertia.location('/')
  }
}
