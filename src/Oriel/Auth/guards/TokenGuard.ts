import { HttpRequest, type Authenticatable, type Container, type Credentials, type Guard, type UserProvider } from '@orieljs/contracts'
import { tokenableType, type PersonalAccessToken, type TokenRepository } from '../tokens/PersonalAccessTokens'

export interface TokenGuardOptions {
  /** Minutes a token lives after creation (null/undefined: until expires_at, or forever). */
  expiration?: number | null
  clock?: () => Date
}

/**
 * Sanctum's personal-access-token guard (`auth:token`): `Authorization: Bearer <id>|<secret>`. The token must exist,
 * match (constant-time SHA-256 comparison), be unexpired and belong to a user of the provider's model.
 */
export class TokenGuard implements Guard {
  #user: Authenticatable | undefined
  #token: PersonalAccessToken | undefined
  #resolved = false

  constructor(
    readonly name: string,
    readonly provider: UserProvider,
    private readonly container: Container,
    private readonly tokens: TokenRepository,
    private readonly options: TokenGuardOptions = {},
  ) {}

  async user<T extends Authenticatable = Authenticatable>(): Promise<T | undefined> {
    if (this.#user !== undefined || this.#resolved) return this.#user as T | undefined
    this.#resolved = true
    const bearer = this.container.bound(HttpRequest) ? this.container.make(HttpRequest).bearerToken() : undefined
    if (bearer === undefined || bearer === '') return undefined
    const found = await this.#authenticate(bearer)
    if (found === undefined) return undefined
    await this.tokens.touch(found.token)
    ;(found.user as Authenticatable & { withAccessToken?(token: PersonalAccessToken): unknown }).withAccessToken?.(found.token)
    this.#user = found.user
    this.#token = found.token
    return found.user as T
  }

  /** The user already resolved in this request (used by request.user()). */
  currentUser(): Authenticatable | undefined {
    return this.#user
  }

  /** The token the request authenticated with. */
  currentAccessToken(): PersonalAccessToken | undefined {
    return this.#token
  }

  async id(): Promise<unknown> {
    return (await this.user())?.getAuthIdentifier()
  }

  async check(): Promise<boolean> {
    return (await this.user()) !== undefined
  }

  async guest(): Promise<boolean> {
    return !(await this.check())
  }

  /** `{ token: '<id>|<secret>' }` is valid when it would authenticate someone. */
  async validate(credentials: Credentials): Promise<boolean> {
    return typeof credentials.token === 'string' && (await this.#authenticate(credentials.token)) !== undefined
  }

  hasUser(): boolean {
    return this.#user !== undefined
  }

  setUser(user: Authenticatable): void {
    this.#user = user
    this.#resolved = true
  }

  async #authenticate(plainText: string): Promise<{ user: Authenticatable; token: PersonalAccessToken } | undefined> {
    const token = await this.tokens.findToken(plainText)
    if (token === undefined || !this.#isValid(token)) return undefined
    const user = await this.provider.retrieveById(token.tokenableId)
    if (user === undefined || tokenableType(user) !== token.tokenableType) return undefined
    return { user, token }
  }

  #isValid(token: PersonalAccessToken): boolean {
    const now = (this.options.clock ?? (() => new Date()))().getTime()
    const expiresAt = token.expiresAt
    // A non-null expires_at that fails to parse counts as expired (fail closed), like the rule for created_at.
    const rawExpiresAt = token.attributes.expires_at
    if (rawExpiresAt !== null && rawExpiresAt !== undefined && expiresAt === undefined) return false
    if (expiresAt !== undefined && expiresAt.getTime() <= now) return false
    const expiration = this.options.expiration
    if (typeof expiration === 'number') {
      const createdAt = token.createdAt
      if (createdAt === undefined || createdAt.getTime() + expiration * 60_000 <= now) return false
    }
    return true
  }
}
