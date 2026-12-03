import type { Authenticatable, Encrypter, ModelInstance } from '@orieljs/contracts'
import type { TwoFactorConfig, TwoFactorMethod } from './config'

/** A user whose two-factor columns can be read and saved: an app's User model. */
export type TwoFactorUser = Authenticatable & Pick<ModelInstance, 'getAttribute' | 'setAttribute' | 'save'>

/**
 * The four columns on `users`: the authenticator secret and the recovery codes, encrypted with the app key, when the
 * secret was confirmed, and the method the user chose.
 */
export class TwoFactorStore {
  constructor(
    private readonly encrypter: Encrypter,
    private readonly config: () => TwoFactorConfig,
  ) {}

  secret(user: TwoFactorUser): string | undefined {
    const stored = user.getAttribute<string | null | undefined>('two_factor_secret')
    return stored ? this.encrypter.decryptString(stored) : undefined
  }

  /** A new secret (or none) is unconfirmed until confirm(). */
  async setSecret(user: TwoFactorUser, secret: string | null): Promise<void> {
    user.setAttribute('two_factor_secret', secret === null ? null : this.encrypter.encryptString(secret))
    user.setAttribute('two_factor_confirmed_at', null)
    await user.save()
  }

  confirmedAt(user: TwoFactorUser): Date | undefined {
    const stored = user.getAttribute<Date | string | null | undefined>('two_factor_confirmed_at')
    return stored ? new Date(stored) : undefined
  }

  async confirm(user: TwoFactorUser): Promise<void> {
    user.setAttribute('two_factor_confirmed_at', new Date())
    await user.save()
  }

  recoveryCodes(user: TwoFactorUser): string[] {
    const stored = user.getAttribute<string | null | undefined>('two_factor_recovery_codes')
    return stored ? (JSON.parse(this.encrypter.decryptString(stored)) as string[]) : []
  }

  /** Stores the codes, encrypted; `null` clears the column. */
  async setRecoveryCodes(user: TwoFactorUser, codes: string[] | null): Promise<void> {
    user.setAttribute('two_factor_recovery_codes', codes === null ? null : this.encrypter.encryptString(JSON.stringify(codes)))
    await user.save()
  }

  /** Whether the user's authenticator counts: set up and confirmed. */
  hasApp(user: TwoFactorUser): boolean {
    return this.secret(user) !== undefined && this.confirmedAt(user) !== undefined
  }

  /** The methods open to the user now: the app's, of those the user can use. */
  methods(user: TwoFactorUser): TwoFactorMethod[] {
    return this.config().methods.filter((method) => method === 'email' || this.hasApp(user))
  }

  /** The method the user is asked for: the one they chose if they can use it, else the app's default, else another. */
  method(user: TwoFactorUser): TwoFactorMethod | undefined {
    const open = this.methods(user)
    const chosen = user.getAttribute<TwoFactorMethod | null | undefined>('two_factor_method')
    if (chosen && open.includes(chosen)) return chosen
    return open.includes(this.config().default) ? this.config().default : open[0]
  }

  async setMethod(user: TwoFactorUser, method: TwoFactorMethod | null): Promise<void> {
    user.setAttribute('two_factor_method', method)
    await user.save()
  }
}
