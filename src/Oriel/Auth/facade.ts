import { AuthFactory, Gate as GateToken, PasswordBroker as PasswordBrokerToken, type Guard, type StatefulGuard, type Token } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { facade } from '@orieljs/support'
import type { AccessGate } from './Access/Gate'
import type { AuthManager } from './AuthManager'
import { PasswordBrokerManager, type PasswordBroker } from './Passwords/PasswordBroker'

/** The Auth facade: the AuthManager (guard(), extend(), and the default guard's user()/check()/attempt()/…). */
export const Auth = facade(AuthFactory as unknown as Token<AuthManager>)

/** The Gate facade. */
export const Gate = facade(GateToken as unknown as Token<AccessGate>)

/** The Password facade: the default password broker, plus broker(name). */
export const Password = facade(PasswordBrokerToken as unknown as Token<PasswordBroker>, {
  broker: (name?: string): PasswordBroker => inject(PasswordBrokerManager).broker(name),
})

/** auth(): the AuthManager; auth(guard): that guard. */
export function auth(): AuthManager
export function auth(guard: string): StatefulGuard | Guard
export function auth(guard?: string): AuthManager | StatefulGuard | Guard {
  const manager = inject(AuthFactory) as AuthManager
  return guard === undefined ? manager : manager.guard(guard)
}
