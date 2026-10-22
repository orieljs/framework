import { ConsoleKernel } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { IdeInfoCommand } from './IdeInfoCommand'

/** Registers `oriel ide:info`, which describes the app for editors. */
export class IdeServiceProvider extends ServiceProvider {
  override boot(): void {
    this.app.make(ConsoleKernel).register(IdeInfoCommand)
  }
}
