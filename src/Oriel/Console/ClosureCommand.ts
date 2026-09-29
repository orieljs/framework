import type { ClosureCommand as ClosureCommandContract, CommandContext } from '@orieljs/contracts'
import { Command } from './Command'
import { parseSignature } from './signature'

type Handler = (this: CommandContext, ...args: unknown[]) => number | void | Promise<number | void>

/** The object returned by ConsoleKernel.command(), like Laravel's Artisan::command() in routes/console.ts. */
export class ClosureCommand extends Command implements ClosureCommandContract {
  override readonly signature: string

  constructor(
    signature: string,
    private readonly handler: Handler,
  ) {
    super()
    this.signature = signature
  }

  /** Like Laravel's ->purpose(...). */
  purpose(description: string): this {
    this.description = description
    return this
  }

  override async handle(): Promise<number | void> {
    const positional = parseSignature(this.signature).arguments.map((arg) => this.argument(arg.name))
    return this.handler.call(this, ...positional)
  }
}
