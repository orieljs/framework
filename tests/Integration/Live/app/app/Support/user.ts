import type { Authenticatable, UserProvider } from '@orieljs/framework/contracts'

/** The one user of the Live-in-Inertia story: no users table, so a provider that knows her alone. */
export class FixtureUser implements Authenticatable {
  readonly id = 1
  readonly name = 'Ann Example'
  #rememberToken: string | undefined

  getAuthIdentifierName(): string {
    return 'id'
  }

  getAuthIdentifier(): unknown {
    return this.id
  }

  getAuthPassword(): string {
    return ''
  }

  getRememberToken(): string | undefined {
    return this.#rememberToken
  }

  setRememberToken(value: string): void {
    this.#rememberToken = value
  }

  getRememberTokenName(): string {
    return 'remember_token'
  }
}

export const ann = new FixtureUser()

export const fixtureUsers: UserProvider = {
  retrieveById: async (id) => (String(id) === '1' ? ann : undefined),
  retrieveByToken: async () => undefined,
  updateRememberToken: async () => undefined,
  retrieveByCredentials: async () => undefined,
  validateCredentials: async () => false,
}
