import { inject } from '@orieljs/container'
import { AuthFactory, Session as SessionToken, type StatefulGuard } from '@orieljs/contracts'
import type { Application } from '@orieljs/foundation'
import {
  AuthenticationError,
  Login,
  RecoveryCodeUsed,
  totpCode,
  TwoFactorAuthenticated,
  TwoFactorChallenge,
  TwoFactorChallenged,
  TwoFactorCode,
  TwoFactorFailed,
  TwoFactorManager,
  type TwoFactorConfig,
} from '@orieljs/auth'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { BcryptHasher } from '@orieljs/hashing'
import { Hasher } from '@orieljs/contracts'
import { createUser, db, User } from '../support'
import { bootTwoFactor, credentials, SECRET, storeOf, visit as visitWith } from './support'

let app: Application
let sent: TwoFactorCode[]
let events: object[]

async function boot(twoFactor?: Partial<TwoFactorConfig>): Promise<void> {
  ;({ app, sent, events } = await bootTwoFactor(twoFactor))
}

const visit = <T>(run: (twoFactor: TwoFactorManager) => Promise<T>) => visitWith(app, run)
const check = () => app.make(AuthFactory).guard().check()
const logout = () => (app.make(AuthFactory).guard() as StatefulGuard).logout()
const store = () => storeOf(app)
const lastCode = () => sent.at(-1)!.code
const named = (cls: abstract new (...args: never[]) => object) => events.filter((event) => event instanceof cls)

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }))
afterEach(() => vi.useRealTimers())

describe('TwoFactor challenge', () => {
  test('with two-factor off, attempt is Auth.attempt', async () => {
    await boot({ enabled: false })
    await createUser()
    await visit(async (twoFactor) => {
      expect(await twoFactor.attempt(credentials)).toBe('authenticated')
      expect(await check()).toBe(true)
    })
    expect(named(Login)).toHaveLength(1)
    expect(sent).toEqual([])
  })

  test('a right password with two-factor on challenges by email', async () => {
    await boot()
    await createUser()
    await visit(async (twoFactor) => {
      expect(await twoFactor.attempt(credentials)).toBe('challenge')
      expect(await check()).toBe(false)
      expect(await twoFactor.challenge()).toEqual({ method: 'email', methods: ['email'], email: 'a***@example.com' })
    })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toBeInstanceOf(TwoFactorCode)
    expect(lastCode()).toMatch(/^\d{6}$/)
    expect(named(TwoFactorChallenged)).toHaveLength(1)
  })

  test('a wrong password is false and sends nothing', async () => {
    await boot()
    await createUser()
    await visit(async (twoFactor) => {
      expect(await twoFactor.attempt({ ...credentials, password: 'nope' })).toBe(false)
      expect(await twoFactor.challenge()).toBeUndefined()
    })
    expect(sent).toEqual([])
  })

  test('the emailed code completes the login once', async () => {
    await boot()
    await createUser()
    await visit(async (twoFactor) => {
      await twoFactor.attempt(credentials)
      const code = lastCode()
      expect(await twoFactor.verify(code)).toBe(true)
      expect(await check()).toBe(true)
      expect(await twoFactor.challenge()).toBeUndefined()
      await logout()
      await twoFactor.attempt(credentials)
      expect(await twoFactor.verify(code)).toBe(false)
    })
    expect(named(TwoFactorAuthenticated)).toHaveLength(1)
  })

  test('attempt() rehashes a password whose cost is out of date', async () => {
    await boot()
    await createUser()
    app.instance(Hasher, new BcryptHasher({ rounds: 5 }))
    await visit(async (twoFactor) => {
      expect(await twoFactor.attempt(credentials)).toBe('challenge')
    })
    expect(String(db.rows('users')[0]!.password)).toMatch(/^\$2y\$05\$/)
  })

  test('a wrong code counts; five wrong codes end the pending login', async () => {
    await boot()
    await createUser()
    await visit(async (twoFactor) => {
      await twoFactor.attempt(credentials)
      const wrong = lastCode() === '000000' ? '111111' : '000000'
      for (let i = 0; i < 4; i++) expect(await twoFactor.verify(wrong)).toBe(false)
      expect(await twoFactor.challenge()).toBeDefined()
      expect(await twoFactor.verify(wrong)).toBe(false)
      expect(await twoFactor.challenge()).toBeUndefined()
      expect(await twoFactor.verify(lastCode())).toBe(false)
    })
    expect(named(TwoFactorFailed)).toHaveLength(5)
  })

  test("a replayed session can't reset the wrong-code count", async () => {
    await boot()
    await createUser()
    await visit(async (twoFactor) => {
      await twoFactor.attempt(credentials)
      const session = inject(SessionToken)
      const kept = session.get('oriel.two_factor.login')
      const wrong = lastCode() === '000000' ? '111111' : '000000'
      for (let i = 0; i < 5; i++) {
        session.put('oriel.two_factor.login', structuredClone(kept))
        expect(await twoFactor.verify(wrong)).toBe(false)
      }
      session.put('oriel.two_factor.login', structuredClone(kept))
      expect(await twoFactor.verify(lastCode())).toBe(false)
      expect(await check()).toBe(false)
    })
  })

  test('wrong codes sent at once all count', async () => {
    await boot()
    await createUser()
    await visit(async (twoFactor) => {
      await twoFactor.attempt(credentials)
      const session = inject(SessionToken)
      const kept = session.get('oriel.two_factor.login')
      const wrong = lastCode() === '000000' ? '111111' : '000000'
      // Each request carries its own copy of the session, read before any of them has counted.
      await Promise.all(
        Array.from({ length: 6 }, () => {
          session.put('oriel.two_factor.login', structuredClone(kept))
          return twoFactor.verify(wrong)
        }),
      )
      session.put('oriel.two_factor.login', structuredClone(kept))
      expect(await twoFactor.verify(lastCode())).toBe(false)
      expect(await check()).toBe(false)
    })
  })

  test('a right code sent at once with five wrong ones is refused: only five codes are checked', async () => {
    await boot()
    await createUser()
    await visit(async (twoFactor) => {
      await twoFactor.attempt(credentials)
      const session = inject(SessionToken)
      const kept = session.get('oriel.two_factor.login')
      const right = lastCode()
      const wrong = right === '000000' ? '111111' : '000000'
      const results = await Promise.all(
        [wrong, wrong, wrong, wrong, wrong, right].map((code) => {
          session.put('oriel.two_factor.login', structuredClone(kept))
          return twoFactor.verify(code)
        }),
      )
      expect(results).toEqual([false, false, false, false, false, false])
      expect(await check()).toBe(false)
    })
    expect(named(TwoFactorFailed)).toHaveLength(5)
  })

  test('a pending login from before the upgrade still counts', async () => {
    await boot()
    await createUser()
    await visit(async (twoFactor) => {
      await twoFactor.attempt(credentials)
      const session = inject(SessionToken)
      session.put('oriel.two_factor.login', { ...session.get<object>('oriel.two_factor.login'), attempts: 4 })
      const wrong = lastCode() === '000000' ? '111111' : '000000'
      expect(await twoFactor.verify(wrong)).toBe(false)
      expect(await twoFactor.challenge()).toBeUndefined()
      expect(await twoFactor.verify(lastCode())).toBe(false)
    })
  })

  test('an email code expires after code_ttl, a pending login after pending_ttl', async () => {
    await boot({ enabled: true, code_ttl: 60, pending_ttl: 600 })
    await createUser()
    await visit(async (twoFactor) => {
      await twoFactor.attempt(credentials)
      vi.setSystemTime(Date.now() + 61_000)
      expect(await twoFactor.verify(lastCode())).toBe(false)
      vi.setSystemTime(Date.now() + 600_000)
      expect(await twoFactor.challenge()).toBeUndefined()
    })
  })

  test('the app method: the TOTP code completes the login; a replayed code is refused', async () => {
    await boot()
    const user = await createUser()
    await app.run(async () => {
      await store().setSecret(user, SECRET)
      await store().confirm(user)
      await store().setMethod(user, 'app')
    })
    await visit(async (twoFactor) => {
      expect(await twoFactor.attempt(credentials)).toBe('challenge')
      expect(sent).toEqual([])
      expect((await twoFactor.challenge())!.methods).toEqual(['email', 'app'])
      const code = totpCode(SECRET, Date.now())
      expect(await twoFactor.verify(code)).toBe(true)
      await logout()
      await twoFactor.attempt(credentials)
      expect(await twoFactor.verify(code)).toBe(false)
      await twoFactor.useMethod('email')
      expect(sent).toHaveLength(1)
      expect((await twoFactor.challenge())!.method).toBe('email')
    })
  })

  test('a recovery code completes the login once and is removed', async () => {
    await boot()
    const user = await createUser()
    await app.run(() => store().setRecoveryCodes(user, ['aaaaa-bbbbb', 'ccccc-ddddd']))
    await visit(async (twoFactor) => {
      await twoFactor.attempt(credentials)
      expect(await twoFactor.verify('AAAAA-BBBBB')).toBe(true)
      await logout()
      await twoFactor.attempt(credentials)
      expect(await twoFactor.verify('aaaaa-bbbbb')).toBe(false)
    })
    const fresh = (await User.find(user.getKey()))!
    expect(await app.run(async () => store().recoveryCodes(fresh))).toEqual(['ccccc-ddddd'])
    expect(named(RecoveryCodeUsed)).toHaveLength(1)
  })

  test('codes are read leniently', async () => {
    await boot()
    await createUser()
    await visit(async (twoFactor) => {
      await twoFactor.attempt(credentials)
      const code = lastCode()
      expect(await twoFactor.verify(`${code.slice(0, 3)} ${code.slice(3)}`)).toBe(true)
    })
  })

  test('resend waits resend_after', async () => {
    await boot()
    await createUser()
    await visit(async (twoFactor) => {
      await twoFactor.attempt(credentials)
      expect(await twoFactor.resend()).toBe(false)
      vi.setSystemTime(Date.now() + 31_000)
      expect(await twoFactor.resend()).toBe(true)
      expect(sent).toHaveLength(2)
      expect(await twoFactor.verify(sent[0]!.code)).toBe(sent[0]!.code === sent[1]!.code)
    })
  })

  test("a completed pending login can't be reused", async () => {
    await boot()
    await createUser()
    await visit(async (twoFactor) => {
      await twoFactor.attempt(credentials)
      const session = inject(SessionToken)
      const pending = session.get('oriel.two_factor.login')
      expect(await twoFactor.verify(lastCode())).toBe(true)
      await logout()
      session.put('oriel.two_factor.login', pending)
      await twoFactor.resend()
      expect(await twoFactor.verify(lastCode())).toBe(false)
      expect(await check()).toBe(false)
    })
  })

  test('the challenge middleware lets a pending login through, and sends anyone else to log in', async () => {
    await boot()
    await createUser()
    await visit(async (twoFactor) => {
      const next = async () => new Response('challenge page')
      await expect(new TwoFactorChallenge().handle({} as never, next)).rejects.toBeInstanceOf(AuthenticationError)
      await twoFactor.attempt(credentials)
      expect(await (await new TwoFactorChallenge().handle({} as never, next)).text()).toBe('challenge page')
    })
  })

  test('requireWhen limits who is challenged', async () => {
    await boot()
    await createUser()
    app.make(TwoFactorManager).requireWhen((user) => (user as User).getAttribute('email') === 'boss@example.com')
    await visit(async (twoFactor) => {
      expect(await twoFactor.attempt(credentials)).toBe('authenticated')
    })
  })
})
