import { ConsoleKernel } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Command } from '../Command'
import { parseSignature } from '../signature'

export class HelpCommand extends Command {
  override readonly signature = 'help {command_name? : The command to show help for}'
  override description = 'Display help for a command'

  override handle(): number {
    const kernel = inject(ConsoleKernel)
    const name = (this.argument('command_name') as string | undefined) ?? 'help'
    const target = kernel.all()[name]
    if (!target) {
      this.error(`Command "${name}" is not defined.`)
      return 1
    }

    const signature = parseSignature(target.signature)
    this.line('Description:')
    this.line(`  ${target.description || '(no description)'}`)
    this.newLine()

    const hasOptions = signature.options.length > 0
    const hasArguments = signature.arguments.length > 0
    const usage = [
      name,
      ...(hasOptions ? ['[options]'] : []),
      ...(hasOptions && hasArguments ? ['[--]'] : []),
      ...signature.arguments.map((a) => (a.required ? `<${a.name}>` : `[${a.name}]`)),
    ]
    const flagOf = (opt: (typeof signature.options)[number]): string =>
      opt.shortcut ? `-${opt.shortcut}, --${opt.name}` : `--${opt.name}`
    const width = Math.max(
      0,
      ...signature.arguments.map((a) => a.name.length),
      ...signature.options.map((o) => flagOf(o).length),
    )
    this.line('Usage:')
    this.line(`  ${usage.join(' ')}`)

    if (hasArguments) {
      this.newLine()
      this.line('Arguments:')
      for (const arg of signature.arguments) this.line(`  ${arg.name.padEnd(width)}  ${arg.description}`)
    }
    if (hasOptions) {
      this.newLine()
      this.line('Options:')
      for (const opt of signature.options) this.line(`  ${flagOf(opt).padEnd(width)}  ${opt.description}`)
    }
    return 0
  }
}
