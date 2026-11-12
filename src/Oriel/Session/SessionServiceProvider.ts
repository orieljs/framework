import { Router, Session } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { StartSession } from './middleware/StartSession'
import { VerifyCsrfToken } from './middleware/VerifyCsrfToken'
import { SessionManager } from './SessionManager'

export class SessionServiceProvider extends ServiceProvider {
  override register(): void {
    // Laravel 11's config/session.php. The cookie name can't come from APP_NAME here (no env() in packages).
    this.mergeConfigFrom(
      {
        driver: 'database',
        lifetime: 120,
        expire_on_close: false,
        encrypt: false,
        files: this.app.storagePath('framework/sessions'),
        connection: null,
        table: 'sessions',
        lottery: [2, 100],
        cookie: 'oriel_session',
        path: '/',
        domain: null,
        secure: null,
        http_only: true,
        same_site: 'lax',
        client_details: false,
      },
      'session',
    )
    this.app.singleton(SessionManager, (container) => new SessionManager(container))
    // At the end of the process: close the redis connection, if the manager opened one.
    this.app.onShutdown(async () => {
      if (this.app.resolved(SessionManager)) await this.app.make(SessionManager).disconnect()
    })
    this.app.scoped(Session, (container) => container.make(SessionManager).build(container))
  }

  override boot(): void {
    if (!this.app.bound(Router)) return
    this.app.make(Router).pushMiddlewareToGroup('web', StartSession).pushMiddlewareToGroup('web', VerifyCsrfToken)
  }
}
