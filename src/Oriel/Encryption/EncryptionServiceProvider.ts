import { ConfigRepository, ConsoleKernel, Encrypter as EncrypterToken } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { Encrypter, parseKey } from './Encrypter'
import { registerKeyGenerateCommand } from './KeyGenerateCommand'

/** config('app.previous_keys'): an array, or a comma-separated string (APP_PREVIOUS_KEYS). */
function previousKeys(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []
  return list.map((key) => String(key).trim()).filter((key) => key !== '')
}

export class EncryptionServiceProvider extends ServiceProvider {
  override register(): void {
    this.mergeConfigFrom({ cipher: 'AES-256-GCM', previous_keys: [] }, 'app')
    this.app.singleton(EncrypterToken, (container) => {
      const config = container.make(ConfigRepository)
      const encrypter = new Encrypter(parseKey(config.get<string | undefined>('app.key')), String(config.get('app.cipher', 'AES-256-GCM')))
      return encrypter.previousKeys(previousKeys(config.get('app.previous_keys')).map((key) => parseKey(key)))
    })
  }

  override boot(): void {
    if (this.app.bound(ConsoleKernel)) registerKeyGenerateCommand(this.app.make(ConsoleKernel), this.app)
  }
}
