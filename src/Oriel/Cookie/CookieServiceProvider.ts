import { ConfigRepository, CookieJar as CookieJarToken, HttpRequest, Router, type Cookie } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { CookieJar } from './CookieJar'
import { AddQueuedCookiesToResponse } from './middleware/AddQueuedCookiesToResponse'
import { EncryptCookies } from './middleware/EncryptCookies'

export class CookieServiceProvider extends ServiceProvider {
  override register(): void {
    // Laravel's CookieServiceProvider takes the jar's defaults from config/session.php.
    this.app.scoped(CookieJarToken, (container) => {
      const config = container.make(ConfigRepository)
      const domain = config.get<string | null | undefined>('session.domain')
      // secure defaults to null (ruling F6); an explicit true/false wins, otherwise it follows the request's scheme
      // (Symfony's setSecureDefault), so cookies built from these defaults (e.g. the remember cookie) are Secure on HTTPS.
      const secureConfig = config.get<boolean | null | undefined>('session.secure', null)
      const secure = secureConfig ?? (container.bound(HttpRequest) && container.make(HttpRequest).url().startsWith('https:'))
      return new CookieJar({
        path: config.get('session.path', '/'),
        domain: domain ?? undefined,
        secure,
        sameSite: config.get<Cookie['sameSite'] | null>('session.same_site', 'lax') ?? 'lax',
      })
    })
  }

  override boot(): void {
    if (!this.app.bound(Router)) return
    this.app.make(Router).pushMiddlewareToGroup('web', EncryptCookies).pushMiddlewareToGroup('web', AddQueuedCookiesToResponse)
  }
}
