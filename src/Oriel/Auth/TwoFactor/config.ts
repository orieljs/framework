import type { ConfigRepository } from '@orieljs/contracts'

export type TwoFactorMethod = 'email' | 'app'

/** `config/auth.ts`'s `two_factor`. */
export interface TwoFactorConfig {
  /** Off by default: on, a correct password asks for a second factor (see requireWhen() to choose who). */
  enabled: boolean
  /** The methods users may use. */
  methods: TwoFactorMethod[]
  /** The method a user has until they set up another. */
  default: TwoFactorMethod
  /** Seconds an emailed code stays valid. */
  code_ttl: number
  /** Seconds a pending login waits for its code. */
  pending_ttl: number
  /** Wrong codes a pending login allows before it ends. */
  max_attempts: number
  /** Seconds before another email code may be sent. */
  resend_after: number
  /** Authenticator steps of clock drift accepted either way. */
  window: number
  /** How many recovery codes a user gets. */
  recovery_codes: number
  /** The name authenticator apps show. Default: `app.name`. */
  issuer?: string
}

export const TWO_FACTOR_DEFAULTS: TwoFactorConfig = {
  enabled: false,
  methods: ['email', 'app'],
  default: 'email',
  code_ttl: 600,
  pending_ttl: 600,
  max_attempts: 5,
  resend_after: 30,
  window: 1,
  recovery_codes: 8,
}

/** The app's `auth.two_factor` over the defaults, key by key (a config file may set only `enabled`). */
export function twoFactorConfig(config: ConfigRepository): TwoFactorConfig {
  return { ...TWO_FACTOR_DEFAULTS, ...config.get<Partial<TwoFactorConfig>>('auth.two_factor', {}) }
}
