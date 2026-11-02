import { ConsoleKernel, Schedule as ScheduleToken } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { AboutCommand } from './commands/AboutCommand'
import { HelpCommand } from './commands/HelpCommand'
import { ListCommand } from './commands/ListCommand'
import { MakeCastCommand } from './commands/make/MakeCastCommand'
import { MakeCommandCommand } from './commands/make/MakeCommandCommand'
import { MakeControllerCommand } from './commands/make/MakeControllerCommand'
import { MakeEventCommand } from './commands/make/MakeEventCommand'
import { MakeFactoryCommand } from './commands/make/MakeFactoryCommand'
import { MakeJobCommand } from './commands/make/MakeJobCommand'
import { MakeListenerCommand } from './commands/make/MakeListenerCommand'
import { MakeMailCommand } from './commands/make/MakeMailCommand'
import { MakeMiddlewareCommand } from './commands/make/MakeMiddlewareCommand'
import { MakeModelCommand } from './commands/make/MakeModelCommand'
import { MakeNotificationCommand } from './commands/make/MakeNotificationCommand'
import { MakeObserverCommand } from './commands/make/MakeObserverCommand'
import { MakePolicyCommand } from './commands/make/MakePolicyCommand'
import { MakeProviderCommand } from './commands/make/MakeProviderCommand'
import { MakeRequestCommand } from './commands/make/MakeRequestCommand'
import { MakeResourceCommand } from './commands/make/MakeResourceCommand'
import { MakeRuleCommand } from './commands/make/MakeRuleCommand'
import { MakeSeederCommand } from './commands/make/MakeSeederCommand'
import { MakeTestCommand } from './commands/make/MakeTestCommand'
import { ScheduleClearCacheCommand } from './commands/ScheduleClearCacheCommand'
import { ScheduleInterruptCommand } from './commands/ScheduleInterruptCommand'
import { ScheduleListCommand } from './commands/ScheduleListCommand'
import { ScheduleRunCommand } from './commands/ScheduleRunCommand'
import { ScheduleWorkCommand } from './commands/ScheduleWorkCommand'
import { TestCommand } from './commands/TestCommand'
import { TinkerCommand } from './commands/TinkerCommand'
import { discoverCommands, loadConsoleRoutes } from './discover'
import { Kernel } from './Kernel'
import { ScheduleImpl } from './Schedule'

export class ConsoleServiceProvider extends ServiceProvider {
  override register(): void {
    // Reserved for future per-stub override paths (spec §4.7 mentions an optional stub:publish, out of v1 scope).
    this.mergeConfigFrom({ stubs: {} }, 'console')
    this.app.singleton(ConsoleKernel, () => {
      const kernel = new Kernel(this.app)
      kernel.bootstrapWith(async () => {
        await discoverCommands(kernel, this.app.appPath('Console/Commands'))
        await loadConsoleRoutes(this.app, kernel)
      })
      return kernel
    })
    this.app.singleton(ScheduleToken, () => new ScheduleImpl())
  }

  override boot(): void {
    this.app
      .make(ConsoleKernel)
      .register(
        ListCommand,
        HelpCommand,
        AboutCommand,
        TestCommand,
        TinkerCommand,
        ScheduleRunCommand,
        ScheduleWorkCommand,
        ScheduleListCommand,
        ScheduleClearCacheCommand,
        ScheduleInterruptCommand,
        MakeControllerCommand,
        MakeModelCommand,
        MakeMiddlewareCommand,
        MakeRequestCommand,
        MakeCommandCommand,
        MakeEventCommand,
        MakeListenerCommand,
        MakeJobCommand,
        MakeMailCommand,
        MakeNotificationCommand,
        MakePolicyCommand,
        MakeProviderCommand,
        MakeSeederCommand,
        MakeFactoryCommand,
        MakeRuleCommand,
        MakeCastCommand,
        MakeObserverCommand,
        MakeResourceCommand,
        MakeTestCommand,
      )

    // Like Laravel's console kernel bootstrap: only in the console (the oriel CLI, or a test calling artisan()),
    // and after every provider, the app's own included, has booted.
    this.app.booted(async (app) => {
      if (!app.runningInConsole()) return
      await app.make(ConsoleKernel).bootstrap()
    })
  }
}
