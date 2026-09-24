import { token, type Class } from './Container'

export interface Authenticatable {
  getAuthIdentifierName(): string
  getAuthIdentifier(): unknown
  getAuthPassword(): string
  getRememberToken(): string | undefined
  setRememberToken(value: string): void
  getRememberTokenName(): string
}

export type Credentials = Record<string, unknown>

export interface UserProvider {
  retrieveById(id: unknown): Promise<Authenticatable | undefined>
  retrieveByToken(id: unknown, token: string): Promise<Authenticatable | undefined>
  updateRememberToken(user: Authenticatable, token: string): Promise<void>
  retrieveByCredentials(credentials: Credentials): Promise<Authenticatable | undefined>
  validateCredentials(user: Authenticatable, credentials: Credentials): Promise<boolean>
}

export interface Guard {
  check(): Promise<boolean>
  guest(): Promise<boolean>
  user<T extends Authenticatable = Authenticatable>(): Promise<T | undefined>
  id(): Promise<unknown>
  validate(credentials: Credentials): Promise<boolean>
  hasUser(): boolean
  setUser(user: Authenticatable): void
}

export interface StatefulGuard extends Guard {
  attempt(credentials: Credentials, remember?: boolean): Promise<boolean>
  once(credentials: Credentials): Promise<boolean>
  login(user: Authenticatable, remember?: boolean): Promise<void>
  loginUsingId(id: unknown, remember?: boolean): Promise<Authenticatable | false>
  logout(): Promise<void>
}

export interface AuthFactory {
  guard(name?: string): StatefulGuard | Guard
  shouldUse(name: string): void
  extend(driver: string, factory: (name: string, config: Record<string, unknown>) => Guard): void
  provider(driver: string, factory: (config: Record<string, unknown>) => UserProvider): void
}
export const AuthFactory = token<AuthFactory>('Auth.Factory')

export type AbilityCallback = (user: Authenticatable | undefined, ...args: unknown[]) => boolean | Promise<boolean>

export interface Gate {
  define(ability: string, callback: AbilityCallback): this
  policy(model: Class<unknown>, policy: Class<unknown>): this
  before(callback: (user: Authenticatable | undefined, ability: string) => boolean | undefined | Promise<boolean | undefined>): this
  allows(ability: string, ...args: unknown[]): Promise<boolean>
  denies(ability: string, ...args: unknown[]): Promise<boolean>
  /** Throws an Authorization OrielError (403) when denied. */
  authorize(ability: string, ...args: unknown[]): Promise<void>
  any(abilities: string[], ...args: unknown[]): Promise<boolean>
  forUser(user: Authenticatable | undefined): Gate
}
export const Gate = token<Gate>('Auth.Gate')

export type PasswordStatus = 'passwords.sent' | 'passwords.reset' | 'passwords.user' | 'passwords.token' | 'passwords.throttled'

export interface PasswordBroker {
  sendResetLink(credentials: Credentials): Promise<PasswordStatus>
  reset(credentials: Credentials, callback: (user: Authenticatable, password: string) => Promise<void>): Promise<PasswordStatus>
}
export const PasswordBroker = token<PasswordBroker>('Auth.PasswordBroker')

export interface MustVerifyEmail {
  hasVerifiedEmail(): boolean
  markEmailAsVerified(): Promise<boolean>
  sendEmailVerificationNotification(): Promise<void>
  getEmailForVerification(): string
}
