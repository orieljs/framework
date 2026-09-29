import { GeneratorCommand } from './GeneratorCommand'
import { NOTIFICATION_STUB } from './stubs'

export class MakeNotificationCommand extends GeneratorCommand {
  override readonly signature = 'make:notification {name} {--force}'
  override description = 'Create a new notification class'
  protected override type(): string {
    return 'Notifications'
  }
  protected override stub(): string {
    return NOTIFICATION_STUB
  }
}
