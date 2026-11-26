import { totpCode, TwoFactor } from '@orieljs/framework'
import type { User } from '../app/Models/User'

/**
 * Sets up and confirms an authenticator app for `user`, as Settings → Two-factor does; returns its secret (for
 * `totpCode(secret, Date.now())`, the code the app would show) and the recovery codes.
 */
export async function withAuthenticatorApp(user: User): Promise<{ secret: string; recoveryCodes: string[] }> {
  const { secret } = await TwoFactor.enableApp(user)
  await TwoFactor.confirmApp(user, totpCode(secret, Date.now()))
  return { secret, recoveryCodes: await TwoFactor.recoveryCodes(user) }
}
