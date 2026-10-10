import { Gate, type Authenticatable } from '@orieljs/contracts'
import { inject } from '@orieljs/container'

/**
 * The framework's base controller, with Laravel's AuthorizesRequests: `await this.authorize('update', post)` throws an
 * AuthorizationError (403, or the status the policy chose) unless the signed-in user may. The app's
 * `app/Http/Controllers/Controller.ts` extends it.
 */
export abstract class Controller {
  /** Authorizes the ability for the signed-in user (the Gate's authorize()). */
  protected async authorize(ability: string, ...args: unknown[]): Promise<void> {
    return inject(Gate).authorize(ability, ...args)
  }

  /** Authorizes the ability for the given user (Gate.forUser(user).authorize()). */
  protected async authorizeForUser(
    user: Authenticatable | undefined,
    ability: string,
    ...args: unknown[]
  ): Promise<void> {
    return inject(Gate).forUser(user).authorize(ability, ...args)
  }
}
