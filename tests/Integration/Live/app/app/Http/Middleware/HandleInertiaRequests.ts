import { InertiaMiddleware } from '@orieljs/framework'
import type { HttpRequest, HttpResponse, Next } from '@orieljs/framework/contracts'
import type { FixtureUser } from '../../Support/user'

/** The Inertia middleware in the `web` group, as an Inertia kit has it; it notes the paths it saw. */
export class HandleInertiaRequests extends InertiaMiddleware {
  static seen: string[] = []

  override async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    HandleInertiaRequests.seen.push(request.path())
    return super.handle(request, next)
  }

  override async share(request: HttpRequest) {
    const user = await request.user<FixtureUser>()

    return {
      ...(await super.share(request)),
      auth: { user: user === undefined ? null : { name: user.name } },
      sharedOnly: 'only-in-inertia-props',
    }
  }
}
