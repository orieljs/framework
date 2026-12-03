import { CacheServiceProvider } from '@orieljs/cache'
import { Repository } from '@orieljs/config'
import { ConfigRepository, DatabaseManager, Encrypter, EventDispatcher, NotificationDispatcher, Session as SessionToken, type Notification } from '@orieljs/contracts'
import { CookieServiceProvider } from '@orieljs/cookie'
import { EncryptionServiceProvider } from '@orieljs/encryption'
import { EventServiceProvider } from '@orieljs/events'
import { Application } from '@orieljs/foundation'
import { HashingServiceProvider } from '@orieljs/hashing'
import { SessionServiceProvider } from '@orieljs/session'
import {
  AuthServiceProvider,
  Login,
  RecoveryCodeUsed,
  TwoFactorAppDisabled,
  TwoFactorAppEnabled,
  TwoFactorAuthenticated,
  TwoFactorChallenged,
  TwoFactorFailed,
  TwoFactorManager,
  type TwoFactorCode,
  type TwoFactorConfig,
} from '@orieljs/auth'
import { twoFactorConfig } from '../../../src/Oriel/Auth/TwoFactor/config'
import { TwoFactorStore } from '../../../src/Oriel/Auth/TwoFactor/store'
import { db, resetDatabase, User } from '../support'

export const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
export const credentials = { email: 'ann@example.com', password: 'secret' }

/** An app with sessions, an array cache, events and Auth, its users on the fake database; mail is caught in `sent`. */
export async function bootTwoFactor(
  twoFactor: Partial<TwoFactorConfig> = { enabled: true },
  cache: Record<string, unknown> = { default: 'array', stores: { array: { driver: 'array' } } },
): Promise<{ app: Application; sent: TwoFactorCode[]; events: object[] }> {
  resetDatabase()
  const sent: TwoFactorCode[] = []
  const events: object[] = []
  const app = new Application(import.meta.dirname)
  app.instance(
    ConfigRepository,
    new Repository({
      app: { key: `base64:${Buffer.alloc(32, 9).toString('base64')}`, name: 'Oriel' },
      hashing: { bcrypt: { rounds: 4 } },
      session: { driver: 'array' },
      cache,
      auth: {
        defaults: { guard: 'web', passwords: 'users' },
        guards: { web: { driver: 'session', provider: 'users' } },
        providers: { users: { driver: 'eloquent', model: User } },
        two_factor: twoFactor,
      },
    }),
  )
  app.instance(DatabaseManager, db)
  app.instance(NotificationDispatcher, {
    send: async (_to: unknown, notification: Notification) => void sent.push(notification as TwoFactorCode),
    sendNow: async () => {},
    route: () => {
      throw new Error('not used')
    },
  } as never)
  for (const provider of [EncryptionServiceProvider, HashingServiceProvider, CookieServiceProvider, SessionServiceProvider, CacheServiceProvider, EventServiceProvider, AuthServiceProvider]) {
    await app.register(provider)
  }
  await app.boot()
  for (const event of [Login, TwoFactorChallenged, TwoFactorFailed, TwoFactorAuthenticated, RecoveryCodeUsed, TwoFactorAppEnabled, TwoFactorAppDisabled]) {
    app.make(EventDispatcher).listen(event, (fired: object) => void events.push(fired))
  }
  return { app, sent, events }
}

/** One browser's visit: a request scope with its session started; everything in `run` shares it. */
export async function visit<T>(app: Application, run: (twoFactor: TwoFactorManager) => Promise<T>): Promise<T> {
  const scope = app.createScope()
  return scope.run(async () => {
    await scope.make(SessionToken).start()
    return run(app.make(TwoFactorManager))
  })
}

/** The store, as the manager makes it, to set a user's columns up directly. */
export function storeOf(app: Application): TwoFactorStore {
  return new TwoFactorStore(app.make(Encrypter), () => twoFactorConfig(app.make(ConfigRepository)))
}
