import { ClassRegistry as ClassRegistryToken, NotificationDispatcher as NotificationDispatcherToken } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { AnonymousNotifiable } from './AnonymousNotifiable'
import { DatabaseNotificationChannel } from './channels/DatabaseNotificationChannel'
import { MailNotificationChannel } from './channels/MailNotificationChannel'
import { Dispatcher } from './Dispatcher'
import { SendQueuedNotifications } from './Jobs/SendQueuedNotifications'

export class NotificationsServiceProvider extends ServiceProvider {
  override register(): void {
    this.app.singleton(NotificationDispatcherToken, (container) => new Dispatcher(container))
    // Namespaced names, registered in register() (not boot()) — the Queue/Bus protocol rule for wrapper classes.
    // ClassRegistry is safe to use here: Application's own constructor binds it before any provider registers.
    const registry = this.app.make(ClassRegistryToken)
    registry.register(SendQueuedNotifications, 'Notifications.SendQueuedNotifications')
    registry.register(AnonymousNotifiable, 'Notifications.AnonymousNotifiable')
  }

  override boot(): void {
    const dispatcher = this.app.make(NotificationDispatcherToken)
    dispatcher.extend('mail', () => new MailNotificationChannel())
    dispatcher.extend('database', () => new DatabaseNotificationChannel())
  }
}
