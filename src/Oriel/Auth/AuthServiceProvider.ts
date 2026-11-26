import { relative } from 'node:path'
import { AuthFactory, ConsoleKernel, DatabaseManager, EventDispatcher, Gate as GateToken, PasswordBroker as PasswordBrokerToken, Router, type CommandContext } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { AccessGate } from './Access/Gate'
import { AuthManager } from './AuthManager'
import { discoverPolicies } from './discoverPolicies'
import { Registered } from './events'
import { SendEmailVerificationNotification } from './listeners/SendEmailVerificationNotification'
import { Authenticate } from './middleware/Authenticate'
import { AuthenticateSession } from './middleware/AuthenticateSession'
import { Authorize } from './middleware/Authorize'
import { EnsureEmailIsVerified } from './middleware/EnsureEmailIsVerified'
import { RequirePassword } from './middleware/RequirePassword'
import { RedirectIfAuthenticated } from './middleware/RedirectIfAuthenticated'
import { PasswordBrokerManager } from './Passwords/PasswordBroker'
import { TokenRepository } from './tokens/PersonalAccessTokens'
import { TWO_FACTOR_DEFAULTS } from './TwoFactor/config'
import { installTwoFactorMigration } from './TwoFactor/InstallCommand'
import { TwoFactorChallenge } from './TwoFactor/middleware'
import { TwoFactorManager } from './TwoFactor/TwoFactorManager'

export class AuthServiceProvider extends ServiceProvider {
  override register(): void {
    // Laravel 11's config/auth.php, plus the `token` guard used by `auth:token` (Sanctum's guard).
    // The user model can't be known here: the app's config/auth.ts sets providers.users.model.
    this.mergeConfigFrom(
      {
        defaults: { guard: 'web', passwords: 'users' },
        guards: {
          web: { driver: 'session', provider: 'users' },
          token: { driver: 'token', provider: 'users', expiration: null },
        },
        providers: { users: { driver: 'eloquent', model: null } },
        passwords: { users: { provider: 'users', table: 'password_reset_tokens', expire: 60, throttle: 60 } },
        password_timeout: 10800,
        two_factor: { ...TWO_FACTOR_DEFAULTS },
      },
      'auth',
    )
    this.app.singleton(AuthFactory, (container) => new AuthManager(container))
    // inject(AuthManager) must get the same instance, not a second manager built by the container.
    this.app.singleton(AuthManager, (container) => container.make(AuthFactory) as AuthManager)
    this.app.singleton(GateToken, () => new AccessGate())
    this.app.singleton(PasswordBrokerManager, (container) => new PasswordBrokerManager(container))
    this.app.singleton(PasswordBrokerToken, (container) => container.make(PasswordBrokerManager).broker())
    this.app.singleton(TokenRepository, (container) => new TokenRepository(() => container.make(DatabaseManager)))
    this.app.singleton(TwoFactorManager, () => new TwoFactorManager())
  }

  override async boot(): Promise<void> {
    if (this.app.bound(Router)) {
      this.app
        .make(Router)
        .aliasMiddleware('auth', Authenticate)
        .aliasMiddleware('auth.session', AuthenticateSession)
        .aliasMiddleware('guest', RedirectIfAuthenticated)
        .aliasMiddleware('can', Authorize)
        .aliasMiddleware('verified', EnsureEmailIsVerified)
        .aliasMiddleware('password.confirm', RequirePassword)
        .aliasMiddleware('two-factor.challenge', TwoFactorChallenge)
    }
    if (this.app.bound(EventDispatcher)) {
      const events = this.app.make(EventDispatcher)
      // Laravel's default: Registered sends the verification mail to users who must verify their email.
      events.listen(Registered, SendEmailVerificationNotification)
      // A password saved on any instance of the signed-in user is the one auth.session keeps for this session.
      const auth = this.app.make(AuthFactory) as unknown as AuthManager
      // A wildcard listener gets (event name, payload); the contract's Listener type only knows the one-argument form.
      const onSaved = (_event: string, payload: unknown[]) => auth.userSaved(payload[0])
      events.listen('eloquent.saved: *', onSaved as unknown as (event: string) => unknown)
    }
    await discoverPolicies(this.app.appPath('Policies'), this.app.make(GateToken) as AccessGate)
    if (this.app.bound(ConsoleKernel)) {
      const app = this.app
      this.app
        .make(ConsoleKernel)
        .command('two-factor:install', function (this: CommandContext) {
          try {
            this.info(`Wrote ${relative(app.basePath(), installTwoFactorMigration(app.databasePath('migrations')))}: run \`oriel migrate\`.`)
            return 0
          } catch (error) {
            this.error(error instanceof Error ? error.message : String(error))
            return 1
          }
        })
        .purpose("Write the migration for two-factor login's columns on users")
    }
  }
}
