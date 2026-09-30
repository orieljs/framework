import { InertiaMiddleware } from '@orieljs/framework'
import type { HttpRequest } from '@orieljs/framework/contracts'

export class HandleInertiaRequests extends InertiaMiddleware {
  override async share(request: HttpRequest) {
    return {
      ...(await super.share(request)),
      auth: { user: null as { id: number; name: string } | null },
    }
  }
}
