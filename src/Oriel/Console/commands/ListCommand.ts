import { ConsoleKernel } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Command } from '../Command'
import { GLOBAL_OPTION_HELP } from '../globalOptions'

export class ListCommand extends Command {
  override readonly signature = 'list {namespace? : Only list commands in this namespace}'
  override description = 'List commands'

  override handle(): number {
    const all = inject(ConsoleKernel).all()
    const namespace = this.argument('namespace') as string | undefined
    const names = Object.keys(all)
      .filter((name) => namespace === undefined || name === namespace || name.startsWith(`${namespace}:`))
      .sort()
    const width = Math.max(0, ...names.map((name) => name.length))
    const describe = (name: string): string => `  ${name.padEnd(width)}  ${all[name]!.description}`

    // The options every command takes, as Laravel's list shows them.
    const optionWidth = Math.max(...GLOBAL_OPTION_HELP.map(([option]) => option.length))
    this.line('Options:')
    for (const [option, help] of GLOBAL_OPTION_HELP) this.line(`  ${option.padEnd(optionWidth)}  ${help}`)
    this.newLine()

    this.line('Available commands:')

    // Un-namespaced commands print first, then namespaced ones grouped under a header line,
    // regardless of where the namespace would otherwise fall alphabetically.
    const unnamespaced = names.filter((name) => !name.includes(':'))
    const namespaced = names.filter((name) => name.includes(':'))

    for (const name of unnamespaced) this.line(describe(name))

    let currentGroup: string | undefined
    for (const name of namespaced) {
      const group = name.slice(0, name.indexOf(':'))
      if (group !== currentGroup) this.line(` ${group}`)
      currentGroup = group
      this.line(describe(name))
    }
    return 0
  }
}
