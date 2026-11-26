import { setTimeout as sleep } from 'node:timers/promises'
import { ConfigRepository, HttpKernel, token } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { ClosureKernel } from '../../../ClosureKernel'
import { ServiceProvider } from '@orieljs/support'

export const RequestCounter = token<{ id: number }>('Fixture.RequestCounter')
let next = 0

export class AppServiceProvider extends ServiceProvider {
  override register() {
    this.app.scoped(RequestCounter, () => ({ id: ++next }))
    this.app.singleton(HttpKernel, () =>
      new ClosureKernel()
        .on('GET', '/', () => `Welcome to ${inject(ConfigRepository).get('app.name')}`)
        .on('GET', '/json', () => ({ ok: true }))
        .on('POST', '/empty', () => undefined)
        .on('GET', '/scope', async () => {
          const first = inject(RequestCounter)
          await sleep(5)
          return { same: first === inject(RequestCounter), id: first.id }
        }),
    )
  }
}
