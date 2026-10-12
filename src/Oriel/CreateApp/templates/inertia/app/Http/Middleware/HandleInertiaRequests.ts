import { Auth, config, InertiaMiddleware } from '@orieljs/framework'
import type { HttpRequest } from '@orieljs/framework/contracts'
import type { User } from '../../Models/User'
import { appearance } from './HandleAppearance'

export class HandleInertiaRequests extends InertiaMiddleware {
  /** The root view loaded on the first page visit: resources/views/app.tsx. */
  protected override rootViewName = 'app'

  /** Props shared with every page (typed for the pages by `oriel inertia:types`). */
  override async share(request: HttpRequest) {
    const user = await Auth.user<User>()

    return {
      ...(await super.share(request)),
      name: String(config('app.name')),
      auth: {
        user:
          user === undefined
            ? null
            : { id: user.id, name: user.name, email: user.email, email_verified_at: user.email_verified_at },
      },
      // The Light / Dark / System switch renders the same on the server and in the browser.
      appearance: appearance(),
    }
  }
}
