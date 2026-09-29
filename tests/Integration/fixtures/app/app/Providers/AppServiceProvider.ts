import { config, Route, ServiceProvider } from '@orieljs/framework'

export class AppServiceProvider extends ServiceProvider {
  override register(): void {}

  override boot(): void {
    Route.pattern('post', '[0-9]+')
    config({ 'fixture.booted': true })
  }
}
