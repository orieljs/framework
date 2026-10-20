import { createHash } from 'node:crypto'
import { EventDispatcher, HttpRequest, type Authenticatable, type MustVerifyEmail } from '@orieljs/contracts'
import { currentContainer, inject } from '@orieljs/container'
import { equals } from './equals'
import { AuthorizationError } from './errors'
import { Verified } from './events'

type VerifyingUser = Authenticatable & MustVerifyEmail & { getKey?(): unknown }

/**
 * Laravel's EmailVerificationRequest, for the verification link's route (`auth` and `signed` middleware): the
 * signed-in user's key must equal the {id} parameter and the sha1 of their email the {hash} parameter, else 403.
 * `await EmailVerificationRequest.validate()` in the action, like a FormRequest.
 */
export class EmailVerificationRequest {
  static async validate(): Promise<Record<string, never>> {
    if (!(await new this().authorize())) throw new AuthorizationError()
    return {}
  }

  async authorize(): Promise<boolean> {
    const request = inject(HttpRequest)
    const user = await request.user<VerifyingUser>()
    if (user === undefined || user === null) return false
    const key = typeof user.getKey === 'function' ? user.getKey() : user.getAuthIdentifier()
    const hash = createHash('sha1').update(user.getEmailForVerification()).digest('hex')
    return equals(String(key), String(request.route('id') ?? '')) && equals(hash, String(request.route('hash') ?? ''))
  }

  rules(): Record<string, never> {
    return {}
  }

  /** Marks the signed-in user's email as verified and fires Verified, unless it already was. */
  async fulfill(): Promise<void> {
    const user = await inject(HttpRequest).user<VerifyingUser>()
    if (user === undefined || user === null || user.hasVerifiedEmail()) return
    await user.markEmailAsVerified()
    const container = currentContainer()
    if (container?.bound(EventDispatcher)) await container.make(EventDispatcher).dispatch(new Verified(user))
  }
}
