import { start } from 'node:repl'
import { Application } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Command } from '../Command'

export interface TinkerRepl {
  context: Record<string, unknown>
  on(event: 'exit', listener: () => void): unknown
}
export type ReplStarter = (options: { prompt: string }) => TinkerRepl

export interface TinkerOptions {
  start?: ReplStarter
}

export class TinkerCommand extends Command {
  override readonly signature = 'tinker'
  override description = 'Interact with your application'

  constructor(private readonly tinkerOptions: TinkerOptions = {}) {
    super()
  }

  override handle(): Promise<number> {
    const app = inject(Application)
    const startRepl = this.tinkerOptions.start ?? ((options) => start(options))
    return new Promise((resolve) => {
      const repl = startRepl({ prompt: 'oriel> ' })
      repl.context.app = app
      repl.on('exit', () => resolve(0))
    })
  }
}
