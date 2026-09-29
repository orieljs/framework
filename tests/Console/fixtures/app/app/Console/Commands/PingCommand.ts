import { Command } from '@orieljs/console'

/** Discovered from app/Console/Commands (no registration anywhere). */
export class PingCommand extends Command {
  override readonly signature = 'app:ping'
  override description = 'Reply with pong'

  override handle(): void {
    this.info('pong')
  }
}

/** Not a command: discovery must skip it. */
export const notACommand = { handle: () => 0 }
