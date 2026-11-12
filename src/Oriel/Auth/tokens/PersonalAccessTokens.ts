import { createHash } from 'node:crypto'
import { ClassRegistry, DatabaseManager, type Authenticatable, type Class, type DatabaseConnection, type Row } from '@orieljs/contracts'
import { currentContainer, inject } from '@orieljs/container'
import { Str } from '@orieljs/support'
import { parseStoredDate } from '../dates'
import { equals } from '../equals'

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex')

/** The name stored in tokenable_type: the ClassRegistry name when registered, else the class name. */
export function tokenableType(user: object): string {
  const container = currentContainer()
  const cls = user.constructor as Class<unknown>
  const registered = container?.bound(ClassRegistry) ? container.make(ClassRegistry).nameOf(cls) : undefined
  return registered ?? cls.name
}

/** A row of personal_access_tokens (Sanctum's PersonalAccessToken). */
export class PersonalAccessToken {
  constructor(
    readonly attributes: Row,
    private readonly repository: TokenRepository,
  ) {}

  get id(): unknown {
    return this.attributes.id
  }

  get name(): string {
    return String(this.attributes.name ?? '')
  }

  get abilities(): string[] {
    const abilities = this.attributes.abilities
    if (Array.isArray(abilities)) return abilities.map(String)
    try {
      const parsed: unknown = JSON.parse(String(abilities ?? '[]'))
      return Array.isArray(parsed) ? parsed.map(String) : []
    } catch {
      return []
    }
  }

  get tokenableType(): string {
    return String(this.attributes.tokenable_type ?? '')
  }

  get tokenableId(): unknown {
    return this.attributes.tokenable_id
  }

  get lastUsedAt(): Date | undefined {
    return parseStoredDate(this.attributes.last_used_at)
  }

  get expiresAt(): Date | undefined {
    return parseStoredDate(this.attributes.expires_at)
  }

  get createdAt(): Date | undefined {
    return parseStoredDate(this.attributes.created_at)
  }

  /** Whether the token grants the ability ('*' grants everything). */
  can(ability: string): boolean {
    const abilities = this.abilities
    return abilities.includes('*') || abilities.includes(ability)
  }

  cant(ability: string): boolean {
    return !this.can(ability)
  }

  delete(): Promise<void> {
    return this.repository.delete(this)
  }
}

export interface NewAccessToken {
  accessToken: PersonalAccessToken
  /** `<id>|<secret>`: shown to the user once; only the SHA-256 of the secret is stored. */
  plainTextToken: string
}

/** Reads and writes personal_access_tokens through the DatabaseManager contract. */
export class TokenRepository {
  constructor(
    private readonly connection: () => DatabaseConnection = () => inject(DatabaseManager),
    private readonly table = 'personal_access_tokens',
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async create(user: Authenticatable, name: string, abilities: string[] = ['*'], expiresAt?: Date): Promise<NewAccessToken> {
    const secret = Str.random(40)
    const now = this.clock()
    const attributes: Row = {
      tokenable_type: tokenableType(user),
      tokenable_id: user.getAuthIdentifier(),
      name,
      token: sha256(secret),
      abilities: JSON.stringify(abilities),
      last_used_at: null,
      expires_at: expiresAt ?? null,
      created_at: now,
      updated_at: now,
    }
    const id = await this.#query().insertGetId(attributes)
    return { accessToken: new PersonalAccessToken({ id, ...attributes }, this), plainTextToken: `${id}|${secret}` }
  }

  /** Finds a token from its plain text (`<id>|<secret>`, or a bare secret), comparing hashes in constant time. */
  async findToken(plainText: string): Promise<PersonalAccessToken | undefined> {
    const separator = plainText.indexOf('|')
    if (separator === -1) {
      const row = await this.#query().where('token', sha256(plainText)).first()
      return row === undefined ? undefined : new PersonalAccessToken(row, this)
    }
    const id = plainText.slice(0, separator)
    const secret = plainText.slice(separator + 1)
    // The id is the table's integer key: anything else, or a number past a bigint, is nobody's token, and PostgreSQL would
    // reject it as a bigint.
    if (!/^\d{1,18}$/.test(id) || secret === '') return undefined
    const row = await this.#query().where('id', id).first()
    if (row === undefined || typeof row.token !== 'string' || !equals(row.token, sha256(secret))) return undefined
    return new PersonalAccessToken(row, this)
  }

  /** Records the token's use (last_used_at). */
  async touch(token: PersonalAccessToken): Promise<void> {
    const now = this.clock()
    token.attributes.last_used_at = now
    await this.#query().where('id', token.id).update({ last_used_at: now })
  }

  async tokensFor(user: Authenticatable): Promise<PersonalAccessToken[]> {
    const rows = await this.#query().where('tokenable_type', tokenableType(user)).where('tokenable_id', user.getAuthIdentifier()).get()
    return rows.all().map((row) => new PersonalAccessToken(row, this))
  }

  async delete(token: PersonalAccessToken): Promise<void> {
    await this.#query().where('id', token.id).delete()
  }

  /** Revokes every token of the user. */
  async revokeAll(user: Authenticatable): Promise<number> {
    return this.#query().where('tokenable_type', tokenableType(user)).where('tokenable_id', user.getAuthIdentifier()).delete()
  }

  #query() {
    return this.connection().table<Row>(this.table)
  }
}

/** createToken(user, name, abilities?, expiresAt?) through the bound TokenRepository. */
export function createToken(user: Authenticatable, name: string, abilities?: string[], expiresAt?: Date): Promise<NewAccessToken> {
  return inject(TokenRepository).create(user, name, abilities, expiresAt)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AuthenticatableConstructor = new (...args: any[]) => Authenticatable

/** Sanctum's HasApiTokens: `class User extends HasApiTokens(AuthenticatableModel(Model)) {}`. */
export function HasApiTokens<TBase extends AuthenticatableConstructor>(Base: TBase) {
  return class WithApiTokens extends Base {
    /** The token the current request authenticated with (set by the token guard). */
    accessToken: PersonalAccessToken | undefined = undefined

    createToken(name: string, abilities?: string[], expiresAt?: Date): Promise<NewAccessToken> {
      return createToken(this, name, abilities, expiresAt)
    }

    tokens(): Promise<PersonalAccessToken[]> {
      return inject(TokenRepository).tokensFor(this)
    }

    tokenCan(ability: string): boolean {
      return this.accessToken?.can(ability) ?? false
    }

    tokenCant(ability: string): boolean {
      return !this.tokenCan(ability)
    }

    currentAccessToken(): PersonalAccessToken | undefined {
      return this.accessToken
    }

    withAccessToken(token: PersonalAccessToken | undefined): this {
      this.accessToken = token
      return this
    }
  }
}
