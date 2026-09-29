import { Application as FoundationApplication, ApplicationBuilder } from '@orieljs/foundation'
import { defaultProviders } from './providers'

/** The application class apps use: configure() includes the framework's providers, as Laravel's does. */
export class Application extends FoundationApplication {
  constructor(basePath: string) {
    super(basePath)
    // Bind this class too, so inject(Application) from '@orieljs/framework' returns the running app.
    this.instance(Application, this)
  }

  static override configure(options: { basePath: string }): ApplicationBuilder {
    return new ApplicationBuilder(new Application(options.basePath)).withProviders(defaultProviders())
  }
}
