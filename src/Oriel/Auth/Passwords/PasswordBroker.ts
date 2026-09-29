import {
  AuthFactory,
  ConfigRepository,
  DatabaseManager,
  Hasher,
  type Authenticatable,
  type Container,
  type Credentials,
  type PasswordBroker as PasswordBrokerContract,
  type PasswordStatus,
  type UserProvider,
} from '@orieljs/contracts'
import { DatabaseTokenRepository, type CanResetPasswordUser } from './DatabaseTokenRepository'

type ResettableUser = Authenticatable & CanResetPasswordUser & { sendPasswordResetNotification?(token: string): Promise<void> }

/** Laravel's PasswordBroker. */
export class PasswordBroker implements PasswordBrokerContract {
  constructor(
    readonly tokens: DatabaseTokenRepository,
    readonly users: UserProvider,
  ) {}

  /** Creates a token and sends it (through `callback`, else user.sendPasswordResetNotification()). */
  async sendResetLink(
    credentials: Credentials,
    callback?: (user: Authenticatable, token: string) => Promise<void> | void,
  ): Promise<PasswordStatus> {
    const user = await this.getUser(credentials)
    if (user === undefined) return 'passwords.user'
    if (await this.tokens.recentlyCreatedToken(user)) return 'passwords.throttled'
    const token = await this.tokens.create(user)
    if (callback !== undefined) await callback(user, token)
    else if (typeof user.sendPasswordResetNotification === 'function') await user.sendPasswordResetNotification(token)
    else throw new Error('User must implement sendPasswordResetNotification() (use AuthenticatableModel).')
    return 'passwords.sent'
  }

  /** Checks the token, then lets `callback` save the new password, then deletes the token. */
  async reset(credentials: Credentials, callback: (user: Authenticatable, password: string) => Promise<void>): Promise<PasswordStatus> {
    const user = await this.getUser(credentials)
    if (user === undefined) return 'passwords.user'
    const token = credentials.token
    if (typeof token !== 'string' || !(await this.tokens.exists(user, token))) return 'passwords.token'
    await callback(user, String(credentials.password ?? ''))
    await this.tokens.delete(user)
    return 'passwords.reset'
  }

  /** The user for the credentials (the token is never part of the query; password keys are ignored by the provider). */
  async getUser(credentials: Credentials): Promise<ResettableUser | undefined> {
    const { token: _token, ...rest } = credentials
    const user = (await this.users.retrieveByCredentials(rest)) as ResettableUser | undefined
    if (user !== undefined && typeof user.getEmailForPasswordReset !== 'function') {
      throw new Error('User must implement CanResetPassword interface.')
    }
    return user
  }

  createToken(user: ResettableUser): Promise<string> {
    return this.tokens.create(user)
  }

  deleteToken(user: ResettableUser): Promise<void> {
    return this.tokens.delete(user)
  }

  tokenExists(user: ResettableUser, token: string): Promise<boolean> {
    return this.tokens.exists(user, token)
  }
}

interface BrokerConfig {
  provider?: string
  table?: string
  /** Minutes a token is valid. */
  expire?: number
  /** Seconds before another token may be created. */
  throttle?: number
  connection?: string | null
}

/** Laravel's PasswordBrokerManager: brokers from config('auth.passwords'). */
export class PasswordBrokerManager {
  readonly #brokers = new Map<string, PasswordBroker>()

  constructor(private readonly app: Container) {}

  broker(name?: string): PasswordBroker {
    const config = this.app.make(ConfigRepository)
    const brokerName = name ?? config.get<string>('auth.defaults.passwords', 'users')
    let broker = this.#brokers.get(brokerName)
    if (broker === undefined) {
      broker = this.#resolve(brokerName)
      this.#brokers.set(brokerName, broker)
    }
    return broker
  }

  #resolve(name: string): PasswordBroker {
    const config = this.app.make(ConfigRepository)
    const settings = config.get<BrokerConfig | undefined>(`auth.passwords.${name}`)
    if (settings === undefined) throw new Error(`Password resetter [${name}] is not defined.`)
    const key = String(config.get('app.key', ''))
    const hashKey = key.startsWith('base64:') ? new Uint8Array(Buffer.from(key.slice(7), 'base64')) : key
    const tokens = new DatabaseTokenRepository(
      () => this.app.make(DatabaseManager).connection(settings.connection ?? undefined),
      this.app.make(Hasher),
      settings.table ?? 'password_reset_tokens',
      hashKey,
      (settings.expire ?? 60) * 60,
      settings.throttle ?? 0,
    )
    const auth = this.app.make(AuthFactory) as AuthFactory & { createUserProvider(name?: string): UserProvider }
    return new PasswordBroker(tokens, auth.createUserProvider(settings.provider))
  }
}
