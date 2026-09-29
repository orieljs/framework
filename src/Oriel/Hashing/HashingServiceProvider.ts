import { ConfigRepository, Hasher } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { HashManager, type HashingConfig } from './HashManager'

export class HashingServiceProvider extends ServiceProvider {
  override register(): void {
    this.mergeConfigFrom(
      {
        driver: 'bcrypt',
        bcrypt: { rounds: 12, verify: true },
        argon: { memory: 65536, threads: 1, time: 4, verify: true },
        rehash_on_login: true,
      },
      'hashing',
    )
    this.app.singleton(Hasher, (container) => new HashManager(() => container.make(ConfigRepository).get<HashingConfig>('hashing', {})))
  }
}
