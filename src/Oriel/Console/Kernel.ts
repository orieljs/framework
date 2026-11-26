import type {
  Application,
  ClosureCommand as ClosureCommandContract,
  Command as CommandContract,
  CommandContext,
  ConsoleKernel as ConsoleKernelContract,
  OptionValue,
} from '@orieljs/contracts'
import { BusDispatcher, ConsoleKernel as ConsoleKernelToken } from '@orieljs/contracts'
import { ClosureCommand } from './ClosureCommand'
import { CommandNotFoundError, InputRequiredError, InvalidSignatureError } from './errors'
import { commandIndex, splitGlobalOptions, splitGlobalParameters } from './globalOptions'
import {
  BufferedConsoleOutput,
  NodeConsoleInput,
  NodeConsoleOutput,
  QueuedConsoleInput,
  ConsoleAbortedError,
  type ConsoleInput,
  type ConsoleIo,
  type ConsoleOutput,
} from './io'
import {
  parseArgv,
  parseSignature,
  resolveArguments,
  resolveOptions,
  validateRequiredArguments,
  type ParsedInput,
  type ParsedSignature,
} from './signature'
import { suggest } from './suggest'

interface BindableCommand {
  bind(args: Record<string, string | string[]>, options: Record<string, OptionValue>, io: ConsoleIo): void
}

/** Everything the kernel needs from the application: a fresh scope per command run, and the version `-V` prints. */
export type KernelApp = Pick<Application, 'createScope'> & { readonly version?: string }

/**
 * Laravel's Artisan::call() parameters: `--name` keys are options, the rest are arguments. Each value is coerced to
 * the declared shape: a flag is set by any truthy value, an array option or variadic argument wraps a single value,
 * and a value option takes the value as a string (`true` is ignored). `false`/`null`/`undefined` are skipped, so the
 * option keeps its default. An undeclared option throws, like Symfony's ArrayInput.
 */
function parametersToInput(parameters: Record<string, unknown>, signature: ParsedSignature): ParsedInput {
  const args: ParsedInput['arguments'] = {}
  const options: ParsedInput['options'] = {}
  const toList = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : [String(value)])
  for (const [key, value] of Object.entries(parameters)) {
    if (key.startsWith('--')) {
      const name = key.slice(2)
      const definition = signature.options.find((option) => option.name === name)
      if (!definition) throw new InvalidSignatureError(`The "--${name}" option does not exist.`)
      if (definition.mode === 'flag') {
        if (value) options[name] = true
        continue
      }
      if (value === false || value === null || value === undefined || value === true) continue
      options[name] = definition.mode === 'array' ? toList(value) : String(value)
      continue
    }
    if (value === false || value === null || value === undefined) continue
    const variadic = signature.arguments.find((argument) => argument.name === key)?.variadic
    args[key] = variadic ? toList(value) : Array.isArray(value) ? value.map(String) : String(value)
  }
  return { arguments: args, options }
}

export class Kernel implements ConsoleKernelContract {
  private readonly commands = new Map<string, CommandContract>()
  private readonly defaultInput: ConsoleInput
  private readonly defaultOutput: ConsoleOutput
  private lastOutput = ''
  /** The classes of the commands registered as classes: each run makes a new one. */
  private readonly classes = new Map<string, new () => CommandContract>()
  private running = 0
  private loader: (() => Promise<void>) | undefined
  private bootstrapping: Promise<void> | undefined

  constructor(
    private readonly app: KernelApp,
    io: { input?: ConsoleInput; output?: ConsoleOutput } = {},
  ) {
    this.defaultInput = io.input ?? new NodeConsoleInput()
    this.defaultOutput = io.output ?? new NodeConsoleOutput()
  }

  /** What bootstrap() runs once: the provider hands it the loading of the app's commands and routes/console.ts. */
  bootstrapWith(loader: () => Promise<void>): void {
    this.loader = loader
  }

  bootstrap(): Promise<void> {
    return (this.bootstrapping ??= this.loader?.() ?? Promise.resolve())
  }

  register(...commands: Array<CommandContract | (new () => CommandContract)>): void {
    for (const entry of commands) {
      const instance = typeof entry === 'function' ? new entry() : entry
      const name = parseSignature(instance.signature).name
      // Last registration wins (Laravel: Artisan's command map is a plain object keyed by name).
      this.commands.set(name, instance)
      if (typeof entry === 'function') this.classes.set(name, entry)
      else this.classes.delete(name)
    }
  }

  command(
    signature: string,
    handler: (this: CommandContext, ...args: unknown[]) => number | void | Promise<number | void>,
  ): ClosureCommandContract {
    const closure = new ClosureCommand(signature, handler)
    this.register(closure)
    return closure
  }

  all(): Record<string, CommandContract> {
    return Object.fromEntries(this.commands)
  }

  output(): string {
    return this.lastOutput
  }

  async call(command: string, parameters: Record<string, unknown> = {}, options: { answers?: string[] } = {}): Promise<number> {
    const output = new BufferedConsoleOutput()
    const code = await this.callWithIo(command, parameters, { input: new QueuedConsoleInput(options.answers), output })
    this.lastOutput = output.combined
    return code
  }

  /** @internal Runs a command with the given I/O. Command.call() passes its own, so nested output isn't swallowed. */
  async callWithIo(command: string, parameters: Record<string, unknown>, io: ConsoleIo): Promise<number> {
    const instance = this.findOrThrow(command)
    const signature = parseSignature(instance.signature)
    const global = splitGlobalParameters(parameters, signature)
    const runIo: ConsoleIo = {
      ...io,
      ...(global.interactive !== undefined && { interactive: global.interactive }),
      ...(global.verbosity !== undefined && { verbosity: global.verbosity }),
    }
    return this.execute(instance, signature, parametersToInput(global.parameters, signature), runIo)
  }

  async handle(argv: string[]): Promise<number> {
    const io = { input: this.defaultInput, output: this.defaultOutput }
    this.running++
    try {
      // Global options may come before the command's name (`oriel -n migrate`) as well as after it.
      const at = commandIndex(argv)
      const leading = splitGlobalOptions(at === -1 ? argv.filter((token) => token !== '--') : argv.slice(0, at)).options
      if (leading.version) return this.printVersion(io.output)
      const [name, ...rest] = this.normalizeTopLevel(at === -1 ? [] : argv.slice(at))
      const instance = this.findOrThrow(name!)
      const signature = parseSignature(instance.signature)
      const split = splitGlobalOptions(rest, signature)
      if (split.options.version) return this.printVersion(io.output)
      const lenient = (instance as { ignoresValidationErrors?: boolean }).ignoresValidationErrors === true
      const input = parseArgv(split.argv, signature, { unknownAsArguments: lenient })
      return await this.execute(instance, signature, input, {
        ...io,
        interactive: leading.interactive && split.options.interactive,
        verbosity: leading.verbosity === -1 || split.options.verbosity === -1 ? -1 : Math.max(leading.verbosity, split.options.verbosity),
      })
    } catch (error) {
      return this.reportTopLevelError(error, io.output)
    } finally {
      // Nested and background handle() calls share the default input; only the outermost run releases it.
      if (--this.running === 0) this.defaultInput.close?.()
    }
  }

  private printVersion(output: ConsoleOutput): number {
    output.write(`Oriel Framework${this.app.version === undefined ? '' : ` ${this.app.version}`}\n`)
    return 0
  }

  private reportTopLevelError(error: unknown, output: ConsoleOutput): number {
    if (error instanceof ConsoleAbortedError) {
      output.writeError(`${error.message}\n`)
      return 130
    }
    if (error instanceof CommandNotFoundError) {
      output.writeError(`${error.message}\n`)
      if (error.suggestions.length > 0) {
        output.writeError('\nDid you mean one of these?\n')
        for (const s of error.suggestions) output.writeError(`    ${s}\n`)
      }
      return 1
    }
    if (error instanceof InvalidSignatureError || error instanceof InputRequiredError) {
      output.writeError(`${error.message}\n`)
      return 1
    }
    output.writeError(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
    return 1
  }

  /**
   * No argv -> list. `--help`/`-h` alone -> list. `<command> --help`/`-h` -> help <command>, unless the flag comes
   * after `--`, where it is a plain positional.
   */
  private normalizeTopLevel(argv: string[]): string[] {
    const [first, ...rest] = argv
    if (first === undefined || first === '--help' || first === '-h') return ['list']
    const beforeSeparator = rest.includes('--') ? rest.slice(0, rest.indexOf('--')) : rest
    if (beforeSeparator.includes('--help') || beforeSeparator.includes('-h')) return ['help', first]
    return [first, ...rest]
  }

  private findOrThrow(name: string): CommandContract {
    const instance = this.commands.get(name)
    if (!instance)
      throw new CommandNotFoundError(`Command "${name}" is not defined.`, suggest(name, [...this.commands.keys()]))
    return instance
  }

  private async execute(
    instance: CommandContract,
    signature: ParsedSignature,
    input: ParsedInput,
    io: ConsoleIo,
  ): Promise<number> {
    validateRequiredArguments(signature, input)
    const scope = this.app.createScope()
    // The kernel running the command is the one inject(ConsoleKernel) and Command.call() see, bound app or not.
    scope.instance(ConsoleKernelToken, this)
    return scope.run(async () => {
      // Its own object for each run, so concurrent runs never share bound input or I/O: a new one from a class, which
      // private members need, and from an instance a layer over it, as it can't be built again.
      const CommandClass = this.classes.get(signature.name)
      const run = (CommandClass === undefined ? Object.create(instance) : new CommandClass()) as CommandContract & Partial<BindableCommand>
      run.bind?.(resolveArguments(signature, input), resolveOptions(signature, input), io)
      try {
        const result = await run.handle()
        return typeof result === 'number' ? result : 0
      } finally {
        // Jobs from dispatchAfterResponse() are kept per scope, and the app terminates outside this one.
        if (scope.bound(BusDispatcher)) {
          await (scope.make(BusDispatcher) as { flushAfterResponse?(): Promise<void> }).flushAfterResponse?.()
        }
      }
    })
  }
}
