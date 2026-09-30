import { InertiaMiddleware } from '@orieljs/inertia'
import type { HttpRequest } from '@orieljs/contracts'

export class HandleInertiaRequests extends InertiaMiddleware {
  override async share(request: HttpRequest) {
    return {
      ...(await super.share(request)),
      appName: 'Oriel',
      auth: { user: { id: 1, name: 'Ann' } },
    }
  }
}
