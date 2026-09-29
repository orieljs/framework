import { PendingCommand } from '../Console/PendingCommand'
import { InteractsWithDatabase } from './InteractsWithDatabase'

/** Laravel's InteractsWithConsole: `await t.artisan('cmd', { user: 1, '--queue': 'high' }).assertExitCode(0)`. */
export abstract class InteractsWithConsole extends InteractsWithDatabase {
  /** The command runs when the returned PendingCommand is awaited; without `await` it never runs. */
  artisan(command: string, parameters: Record<string, unknown> = {}): PendingCommand {
    return new PendingCommand(this.app, command, parameters)
  }
}
