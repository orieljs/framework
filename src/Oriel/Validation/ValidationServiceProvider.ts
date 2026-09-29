import { ValidationFactory as ValidationFactoryToken } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { ValidationFactoryImpl } from './ValidationFactory'

export class ValidationServiceProvider extends ServiceProvider {
  override register(): void {
    this.app.singleton(ValidationFactoryToken, () => new ValidationFactoryImpl())
  }
}
