import { Gate, type Authenticatable } from '@orieljs/contracts'
import { inject } from '@orieljs/container'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AuthorizableConstructor = new (...args: any[]) => Authenticatable

const list = (abilities: string | readonly string[]): string[] => (typeof abilities === 'string' ? [abilities] : [...abilities])

/**
 * Laravel's Authorizable trait: `user.can('update', post)` asks the Gate about this user (Gate.forUser), whoever is
 * signed in. `class User extends Authorizable(AuthenticatableModel(Model)) {}`.
 */
export function Authorizable<TBase extends AuthorizableConstructor>(Base: TBase) {
  return class AuthorizableUser extends Base {
    /** Whether the user has the ability (every one, for a list); the arguments go to the policy or ability callback. */
    async can(abilities: string | readonly string[], ...args: unknown[]): Promise<boolean> {
      const gate = inject(Gate).forUser(this)
      for (const ability of list(abilities)) if (!(await gate.allows(ability, ...args))) return false
      return true
    }

    /** Whether the user has any of the abilities. */
    async canAny(abilities: string | readonly string[], ...args: unknown[]): Promise<boolean> {
      return inject(Gate).forUser(this).any(list(abilities), ...args)
    }

    /** Whether the user lacks the ability (any one, for a list). */
    async cant(abilities: string | readonly string[], ...args: unknown[]): Promise<boolean> {
      return !(await this.can(abilities, ...args))
    }

    /** The same as cant(). */
    cannot(abilities: string | readonly string[], ...args: unknown[]): Promise<boolean> {
      return this.cant(abilities, ...args)
    }
  }
}
