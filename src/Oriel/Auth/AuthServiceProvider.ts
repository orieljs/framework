import { AuthFactory, DatabaseManager, EventDispatcher, Gate as GateToken, PasswordBroker as PasswordBrokerToken, Router } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { AccessGate } from './Access/Gate'
import { AuthManager } from './AuthManager'
import { discoverPolicies } from './discoverPolicies'
import { Registered } from './events'
import { SendEmailVerificationNotification } from './listeners/SendEmailVerificationNotification'
import { Authenticate } from './middleware/Authenticate'
import { Authorize } from './middleware/Authorize'
import { EnsureEmailIsVerified } from './middleware/EnsureEmailIsVerified'
import { RedirectIfAuthenticated } from './middleware/RedirectIfAuthenticated'
import { PasswordBrokerManager } from './Passwords/PasswordBroker'
import { TokenRepository } from './tokens/PersonalAccessTokens'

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
  }

  override async boot(): Promise<void> {
    if (this.app.bound(Router)) {
      this.app
        .make(Router)
        .aliasMiddleware('auth', Authenticate)
        .aliasMiddleware('guest', RedirectIfAuthenticated)
        .aliasMiddleware('can', Authorize)
        .aliasMiddleware('verified', EnsureEmailIsVerified)
    }
    // Laravel's default: Registered sends the verification mail to users who must verify their email.
    if (this.app.bound(EventDispatcher)) this.app.make(EventDispatcher).listen(Registered, SendEmailVerificationNotification)
    await discoverPolicies(this.app.appPath('Policies'), this.app.make(GateToken) as AccessGate)
  }
}
