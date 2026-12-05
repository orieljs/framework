import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { currentContainer, inject } from '@orieljs/container'
import {
  AuthFactory,
  CacheManager,
  ConfigRepository,
  Encrypter,
  EventDispatcher,
  Session,
  type Authenticatable,
  type Credentials,
  type StatefulGuard,
  type UserProvider,
} from '@orieljs/contracts'
import { sendNotification } from '../AuthenticatableModel'
import { Attempting, Failed } from '../events'
import { TwoFactorAppAlreadyEnabledError } from '../errors'
import { twoFactorConfig, type TwoFactorConfig, type TwoFactorMethod } from './config'
import { RecoveryCodeUsed, TwoFactorAppDisabled, TwoFactorAppEnabled, TwoFactorAuthenticated, TwoFactorChallenged, TwoFactorFailed } from './events'
import { qrSvg } from './qr'
import { generateRecoveryCodes, normalizeCode } from './recoveryCodes'
import { TwoFactorStore, type TwoFactorUser } from './store'
import { TwoFactorCode } from './TwoFactorCode'
import { generateSecret, otpauthUrl, verifyTotp } from './totp'

/** The session key of a login waiting for its second factor. */
export const PENDING_LOGIN = 'oriel.two_factor.login'

interface PendingLogin {
  id: unknown
  remember: boolean
  method: TwoFactorMethod
  expires: number
  /** Only in a pending login written by alpha.14 or earlier: its wrong codes so far. The count now lives in the cache. */
  attempts?: number
  /** Checked against the cache, so a copy of the payload kept from before the login completed can't be replayed. */
  nonce: string
}

interface EmailCode {
  hash: string
  sent: number
  expires: number
}

/** The session guard's parts the challenge uses beyond the contract. */
type SessionGuardLike = StatefulGuard & {
  provider: UserProvider
  getLastAttempted(): Authenticatable | undefined
  rehashIfRequired?(user: Authenticatable, credentials: Credentials): Promise<void>
}

const pendingKey = (nonce: string) => `oriel:two-factor:pending:${nonce}`
/** Wrong codes for one pending login, in the cache: a replayed or concurrent copy of the session can't reset them. */
const attemptsKey = (nonce: string) => `oriel:two-factor:attempts:${nonce}`
const emailKey = (id: unknown) => `oriel:two-factor:email:${String(id)}`
const stepKey = (id: unknown) => `oriel:two-factor:totp:${String(id)}`
/** The per-user lock a code is checked and spent under, so the same code sent twice at once is spent once. */
const recoveryLockKey = (id: unknown) => `oriel:two-factor:recovery:${String(id)}`

/** `a***@example.com`: enough for the challenge page to say where the code went. */
function maskEmail(email: unknown): string {
  const [name = '', domain = ''] = String(email ?? '').split('@')
  return `${name.slice(0, 1)}***@${domain}`
}

/**
 * Two-factor login (Laravel Fortify's, with an emailed code as well): `attempt()` checks the password and, when a second
 * factor is required, keeps a pending login in the session instead of logging in; `verify()` completes it with the
 * code (email or authenticator app, as the user's method is) or a recovery code.
 */
export class TwoFactorManager {
  #requireWhen: ((user: Authenticatable) => boolean | Promise<boolean>) | undefined

  /** Who is asked for a second factor when two-factor is on. Default: everyone. */
  requireWhen(callback: ((user: Authenticatable) => boolean | Promise<boolean>) | undefined): void {
    this.#requireWhen = callback
  }

  /**
   * Checks the credentials. `'authenticated'`: logged in (two-factor off, not required for this user, or no method
   * open to them). `'challenge'`: the password was right and the code is asked for (an email method's code is sent
   * now). `false`: wrong credentials.
   */
  async attempt(credentials: Credentials, remember = false): Promise<'authenticated' | 'challenge' | false> {
    const config = this.#config()
    const guard = this.#guard()
    if (!config.enabled) return (await guard.attempt(credentials, remember)) ? 'authenticated' : false

    const guardName = inject(ConfigRepository).get<string>('auth.defaults.guard', 'web')
    await this.#dispatch(new Attempting(guardName, credentials, remember))
    const valid = await guard.validate(credentials)
    const user = guard.getLastAttempted() as TwoFactorUser | undefined
    if (!valid || user === undefined) {
      await this.#dispatch(new Failed(guardName, user, credentials))
      return false
    }
    const method = this.#store().method(user)
    if (method === undefined || !(await (this.#requireWhen?.(user) ?? true))) {
      // Rehashed only when the password completes the login: with a challenge, a wrong second factor changes nothing
      // (Fortify leaves the hash as it is too).
      await guard.rehashIfRequired?.(user, credentials)
      await guard.login(user, remember)
      return 'authenticated'
    }
    const nonce = randomBytes(16).toString('hex')
    const record: PendingLogin = { id: user.getAuthIdentifier(), remember, method, expires: Date.now() + config.pending_ttl * 1000, nonce }
    inject(Session).put(PENDING_LOGIN, record)
    await inject(CacheManager).put(pendingKey(nonce), true, config.pending_ttl)
    if (method === 'email') await this.#sendCode(user)
    await this.#dispatch(new TwoFactorChallenged(user, method))
    return 'challenge'
  }

  /** The pending login, for the challenge page: the method asked for, the others open, and where an email code went. */
  async challenge(): Promise<{ method: TwoFactorMethod; methods: TwoFactorMethod[]; email: string } | undefined> {
    const pending = await this.#pending()
    if (pending === undefined) return undefined
    return { method: pending.record.method, methods: this.#store().methods(pending.user), email: maskEmail(pending.user.getAttribute('email')) }
  }

  /** A 6-digit code for the pending method, or a recovery code. True: the user is logged in. */
  async verify(code: string): Promise<boolean> {
    const pending = await this.#pending()
    if (pending === undefined) return false
    const { record, user } = pending
    // The attempt is counted before the code is checked, so codes sent at once can't all be tried: one past the limit
    // ends the pending login unchecked.
    const attempts = await this.#countAttempt(record)
    const max = this.#config().max_attempts
    if (attempts > max) {
      await this.#end(record)
      return false
    }
    const typed = normalizeCode(code)
    let used: TwoFactorMethod | 'recovery' | undefined
    if (/^\d{6}$/.test(typed)) {
      if (record.method === 'app' ? await this.#checkApp(user, typed) : await this.#checkEmail(user, typed)) used = record.method
    } else if (/^[a-z0-9]{10}$/.test(typed) && (await this.#checkRecovery(user, typed))) {
      used = 'recovery'
    }
    if (used === undefined) {
      await this.#dispatch(new TwoFactorFailed(user, record.method))
      if (attempts >= max) await this.#end(record)
      return false
    }
    await this.#end(record)
    await this.#guard().login(user, record.remember)
    await this.#dispatch(new TwoFactorAuthenticated(user, used))
    return true
  }

  /**
   * Asks for another of the user's methods. Switching to email mails a code, unless one went out in the last
   * `resend_after` seconds (that one still works), so switching back and forth can't flood the user's inbox.
   */
  async useMethod(method: TwoFactorMethod): Promise<void> {
    const pending = await this.#pending()
    if (pending === undefined || !this.#store().methods(pending.user).includes(method)) return
    pending.record.method = method
    inject(Session).put(PENDING_LOGIN, pending.record)
    if (method === 'email' && !(await this.#sentRecently(pending.record.id))) await this.#sendCode(pending.user)
  }

  /** Sends a new email code; false within `resend_after` seconds of the last one, or when the method isn't email. */
  async resend(): Promise<boolean> {
    const pending = await this.#pending()
    if (pending === undefined || pending.record.method !== 'email') return false
    if (await this.#sentRecently(pending.record.id)) return false
    await this.#sendCode(pending.user)
    return true
  }

  /** Whether an email code went to the user within the last `resend_after` seconds. */
  async #sentRecently(id: unknown): Promise<boolean> {
    const last = await inject(CacheManager).get<EmailCode>(emailKey(id))
    return last !== undefined && Date.now() - last.sent < this.#config().resend_after * 1000
  }

  /**
   * Starts setting up an authenticator app: a new secret (unconfirmed, so it doesn't count yet), the `otpauth://` URL
   * and a QR code of it for the app to scan. A user whose app already works must disableApp() first: a new secret would
   * stop the old app's codes without a word.
   */
  async enableApp(user: TwoFactorUser): Promise<{ secret: string; url: string; svg: string }> {
    if (this.#store().hasApp(user)) throw new TwoFactorAppAlreadyEnabledError()
    const secret = generateSecret()
    await this.#store().setSecret(user, secret)
    return this.#setup(user, secret)
  }

  /**
   * An app being set up (enableApp() called, not yet confirmed): its secret, URL and QR code again, so a page can show
   * them after a reload or a wrong code. Undefined before enableApp() and once the app is confirmed.
   */
  async appSetup(user: TwoFactorUser): Promise<{ secret: string; url: string; svg: string } | undefined> {
    const store = this.#store()
    const secret = store.secret(user)
    if (secret === undefined || store.confirmedAt(user) !== undefined) return undefined
    return this.#setup(user, secret)
  }

  #setup(user: TwoFactorUser, secret: string): { secret: string; url: string; svg: string } {
    const issuer = this.#config().issuer ?? inject(ConfigRepository).get<string>('app.name', 'Oriel')
    const url = otpauthUrl({ secret, issuer, account: String(user.getAttribute('email') ?? user.getAuthIdentifier()) })
    return { secret, url, svg: qrSvg(url) }
  }

  /** Whether the user's authenticator app works: set up and confirmed. */
  hasApp(user: TwoFactorUser): boolean {
    return this.#store().hasApp(user)
  }

  /** Confirms the app with a code from it: then it counts, becomes the user's method, and recovery codes are made. */
  async confirmApp(user: TwoFactorUser, code: string): Promise<boolean> {
    const store = this.#store()
    const secret = store.secret(user)
    const step = secret === undefined ? undefined : verifyTotp(secret, normalizeCode(code), Date.now(), this.#config().window)
    if (step === undefined) return false
    await store.confirm(user)
    await store.setMethod(user, 'app')
    // New codes for the new app, as Fortify: any the user had stop working.
    await store.setRecoveryCodes(user, generateRecoveryCodes(this.#config().recovery_codes))
    // The confirming code is spent: it can't also complete a login within its window.
    const cache = inject(CacheManager)
    const last = await cache.get<number>(stepKey(user.getAuthIdentifier()))
    if (last === undefined || last < step) await cache.put(stepKey(user.getAuthIdentifier()), step, 300)
    await this.#dispatch(new TwoFactorAppEnabled(user))
    return true
  }

  /** Removes the authenticator app: the secret and its recovery codes are forgotten, and the user is asked by email again. */
  async disableApp(user: TwoFactorUser): Promise<void> {
    const store = this.#store()
    await store.setSecret(user, null)
    await store.setMethod(user, null)
    await store.setRecoveryCodes(user, null)
    await this.#dispatch(new TwoFactorAppDisabled(user))
  }

  /** The method the user prefers; one they can't use (an unconfirmed app, one the app turned off) isn't asked for. */
  async setMethod(user: TwoFactorUser, method: TwoFactorMethod): Promise<void> {
    await this.#store().setMethod(user, method)
  }

  /** The user's recovery codes, made on first ask (show them once, and offer to make new ones). */
  async recoveryCodes(user: TwoFactorUser): Promise<string[]> {
    const store = this.#store()
    const codes = store.recoveryCodes(user)
    if (codes.length > 0) return codes
    return this.regenerateRecoveryCodes(user)
  }

  /** The user's recovery codes as they are, `[]` when they have none: never makes them (for a page that only shows them). */
  async storedRecoveryCodes(user: TwoFactorUser): Promise<string[]> {
    return this.#store().recoveryCodes(user)
  }

  /** New recovery codes; the old ones stop working. */
  async regenerateRecoveryCodes(user: TwoFactorUser): Promise<string[]> {
    const codes = generateRecoveryCodes(this.#config().recovery_codes)
    await this.#store().setRecoveryCodes(user, codes)
    return codes
  }

  #config(): TwoFactorConfig {
    return twoFactorConfig(inject(ConfigRepository))
  }

  #store(): TwoFactorStore {
    return new TwoFactorStore(inject(Encrypter), () => this.#config())
  }

  #guard(): SessionGuardLike {
    return inject(AuthFactory).guard() as SessionGuardLike
  }

  async #dispatch(event: object): Promise<void> {
    const container = currentContainer()
    if (container?.bound(EventDispatcher)) await container.make(EventDispatcher).dispatch(event)
  }

  /** The live pending login and its user; an expired, replayed or orphaned one is forgotten. */
  async #pending(): Promise<{ record: PendingLogin; user: TwoFactorUser } | undefined> {
    const session = inject(Session)
    const record = session.get<PendingLogin | undefined>(PENDING_LOGIN)
    if (record === undefined || record === null) return undefined
    const live = record.expires > Date.now() && (await inject(CacheManager).get<boolean>(pendingKey(record.nonce))) === true
    const user = live ? ((await this.#guard().provider.retrieveById(record.id)) as TwoFactorUser | undefined) : undefined
    if (user === undefined) {
      session.forget(PENDING_LOGIN)
      return undefined
    }
    return { record, user }
  }

  /** Counts an attempt at the pending login and returns the count so far, starting from an older record's own. */
  async #countAttempt(record: PendingLogin): Promise<number> {
    const cache = inject(CacheManager)
    const ttl = Math.max(1, Math.ceil((record.expires - Date.now()) / 1000))
    await cache.add(attemptsKey(record.nonce), record.attempts ?? 0, ttl)
    return cache.increment(attemptsKey(record.nonce))
  }

  async #end(record: PendingLogin): Promise<void> {
    inject(Session).forget(PENDING_LOGIN)
    const cache = inject(CacheManager)
    await cache.forget(pendingKey(record.nonce))
    await cache.forget(attemptsKey(record.nonce))
  }

  #hash(code: string): string {
    return createHmac('sha256', inject(Encrypter).getKey()).update(code).digest('hex')
  }

  async #sendCode(user: TwoFactorUser): Promise<void> {
    const config = this.#config()
    const code = String(randomInt(1_000_000)).padStart(6, '0')
    const now = Date.now()
    const stored: EmailCode = { hash: this.#hash(code), sent: now, expires: now + config.code_ttl * 1000 }
    await inject(CacheManager).put(emailKey(user.getAuthIdentifier()), stored, config.code_ttl)
    await sendNotification(user, new TwoFactorCode(code, Math.round(config.code_ttl / 60)))
  }

  /** Runs a code check under the user's lock (on every cache store), so two requests can't both spend one code. */
  #locked(user: TwoFactorUser, check: () => Promise<boolean>): Promise<boolean> {
    return inject(CacheManager)
      .lock(recoveryLockKey(user.getAuthIdentifier()), 10)
      .block(5, check) as Promise<boolean>
  }

  #checkEmail(user: TwoFactorUser, code: string): Promise<boolean> {
    return this.#locked(user, () => this.#checkEmailCode(user, code))
  }

  async #checkEmailCode(user: TwoFactorUser, code: string): Promise<boolean> {
    const cache = inject(CacheManager)
    const stored = await cache.get<EmailCode>(emailKey(user.getAuthIdentifier()))
    if (stored === undefined || stored.expires <= Date.now()) return false
    if (!timingSafeEqual(Buffer.from(stored.hash), Buffer.from(this.#hash(code)))) return false
    await cache.forget(emailKey(user.getAuthIdentifier()))
    return true
  }

  #checkApp(user: TwoFactorUser, code: string): Promise<boolean> {
    return this.#locked(user, () => this.#checkAppCode(user, code))
  }

  async #checkAppCode(user: TwoFactorUser, code: string): Promise<boolean> {
    const store = this.#store()
    const secret = store.secret(user)
    if (secret === undefined || !store.hasApp(user)) return false
    const step = verifyTotp(secret, code, Date.now(), this.#config().window)
    if (step === undefined) return false
    const cache = inject(CacheManager)
    const last = await cache.get<number>(stepKey(user.getAuthIdentifier()))
    if (last !== undefined && step <= last) return false
    await cache.put(stepKey(user.getAuthIdentifier()), step, 300)
    return true
  }

  #checkRecovery(user: TwoFactorUser, code: string): Promise<boolean> {
    return this.#locked(user, () => this.#spendRecoveryCode(user, code))
  }

  /** Inside the lock the codes are read again from the database: another request may have just spent one. */
  async #spendRecoveryCode(user: TwoFactorUser, code: string): Promise<boolean> {
    const store = this.#store()
    const fresh = (await this.#guard().provider.retrieveById(user.getAuthIdentifier())) as TwoFactorUser | undefined
    if (fresh !== undefined) user.setAttribute('two_factor_recovery_codes', fresh.getAttribute('two_factor_recovery_codes'))
    const codes = store.recoveryCodes(user)
    const index = codes.findIndex((candidate) => normalizeCode(candidate) === code)
    if (index === -1) return false
    await store.setRecoveryCodes(user, codes.filter((_, i) => i !== index))
    await this.#dispatch(new RecoveryCodeUsed(user))
    return true
  }
}
