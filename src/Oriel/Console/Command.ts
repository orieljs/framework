import type { CommandContext, ConsoleKernel as ConsoleKernelContract, OptionValue } from '@orieljs/contracts'
import { ConsoleKernel } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { InputRequiredError, InvalidSignatureError } from './errors'
import type { ConsoleInput, ConsoleIo, ConsoleOutput } from './io'
import { NodeConsoleInput, NodeConsoleOutput } from './io'

export type { OptionValue } from '@orieljs/contracts'

/** Console's Kernel also runs a nested command with the caller's I/O, so `this.call()` output isn't swallowed. */
interface IoCallingKernel extends ConsoleKernelContract {
  callWithIo?(command: string, parameters: Record<string, unknown>, io: ConsoleIo): Promise<number>
}

/**
 * The Laravel-style CLI command base class. Concrete commands declare `signature` and implement `handle()`.
 * It implements the contract `CommandContext`, which is `this` inside closure commands.
 */
export abstract class Command implements CommandContext {
  abstract readonly signature: string
  description = ''

  private boundArguments: Record<string, string | string[]> = {}
  private boundOptions: Record<string, OptionValue> = {}
  private consoleOutput: ConsoleOutput = new NodeConsoleOutput()
  private consoleInput: ConsoleInput = new NodeConsoleInput()
  private interactive = true
  private level = 0

  abstract handle(): number | void | Promise<number | void>

  /** @internal Read by the kernel: options this command doesn't declare become arguments (ignoreValidationErrors()). */
  ignoresValidationErrors = false

  /** Laravel's ignoreValidationErrors(): options the signature doesn't declare reach the command as arguments. */
  ignoreValidationErrors(): void {
    this.ignoresValidationErrors = true
  }

  /** @internal Set by the kernel before handle() runs. */
  bind(args: Record<string, string | string[]>, options: Record<string, OptionValue>, io: ConsoleIo): void {
    this.boundArguments = args
    this.boundOptions = options
    this.consoleInput = io.input
    this.consoleOutput = io.output
    this.interactive = io.interactive ?? true
    this.level = io.verbosity ?? 0
  }

  /** -1 with -q/--quiet, 1, 2 or 3 with -v, -vv or -vvv, else 0 (Laravel's getOutput()->getVerbosity(), as a number). */
  verbosity(): number {
    return this.level
  }

  argument(name: string): string | string[] | undefined {
    return this.boundArguments[name]
  }

  arguments(): Record<string, string | string[]> {
    return { ...this.boundArguments }
  }

  /** undefined when the option isn't declared, or when it's a value option with no default and none was passed. */
  option(name: string): OptionValue {
    return this.boundOptions[name]
  }

  options(): Record<string, OptionValue> {
    return { ...this.boundOptions }
  }

  info(message: string): void {
    if (this.level >= 0) this.consoleOutput.write(`${message}\n`)
  }
  line(message = ''): void {
    if (this.level >= 0) this.consoleOutput.write(`${message}\n`)
  }
  comment(message: string): void {
    if (this.level >= 0) this.consoleOutput.write(`${message}\n`)
  }
  warn(message: string): void {
    if (this.level >= 0) this.consoleOutput.writeError(`${message}\n`)
  }
  error(message: string): void {
    this.consoleOutput.writeError(`${message}\n`)
  }
  newLine(count = 1): void {
    if (this.level >= 0) this.consoleOutput.write('\n'.repeat(count))
  }

  table(headers: string[], rows: string[][]): void {
    const widths = headers.map((header, i) => Math.max(header.length, ...rows.map((row) => (row[i] ?? '').length)))
    const border = `+${widths.map((w) => '-'.repeat(w + 2)).join('+')}+`
    const renderRow = (cells: string[]) => `| ${cells.map((cell, i) => (cell ?? '').padEnd(widths[i]!)).join(' | ')} |`
    this.line(border)
    this.line(renderRow(headers))
    this.line(border)
    for (const row of rows) this.line(renderRow(row))
    this.line(border)
  }

  async ask(question: string, defaultValue?: string): Promise<string> {
    if (!this.interactive) return defaultValue ?? ''
    const suffix = defaultValue !== undefined ? ` (${defaultValue})` : ''
    const answer = (await this.consoleInput.question(`${question}${suffix}: `)).trim()
    return answer === '' && defaultValue !== undefined ? defaultValue : answer
  }

  /** Asks without showing what's typed, in a terminal. Unlike ask(), the answer isn't trimmed: a secret may start or end with a space. */
  async secret(question: string): Promise<string> {
    if (!this.interactive) throw new InputRequiredError(question)
    return this.consoleInput.question(`${question}: `, { hidden: true })
  }

  async confirm(question: string, defaultValue = false): Promise<boolean> {
    if (!this.interactive) return defaultValue
    const hint = defaultValue ? 'Y/n' : 'y/N'
    const answer = (await this.consoleInput.question(`${question} (${hint}): `)).trim().toLowerCase()
    if (answer === '') return defaultValue
    return answer === 'y' || answer === 'yes'
  }

  async choice(question: string, choices: string[], defaultIndex?: number): Promise<string> {
    if (!this.interactive) {
      const fallback = defaultIndex !== undefined ? choices[defaultIndex] : undefined
      if (fallback === undefined) throw new InputRequiredError(question)
      return fallback
    }
    this.line(question)
    choices.forEach((choice, i) => this.line(`  [${i}] ${choice}`))
    const defaultValue = defaultIndex !== undefined ? choices[defaultIndex] : undefined
    const answer = await this.ask('Choice', defaultValue)
    if (choices.includes(answer)) return answer
    const index = Number(answer)
    if (Number.isInteger(index) && choices[index] !== undefined) return choices[index]!
    throw new InvalidSignatureError(`"${answer}" is not a valid choice.`)
  }

  /**
   * Runs another command through the kernel, but only if a component actually registered it. Like Laravel's
   * `$this->call()`, the nested command writes to this command's output.
   */
  protected async call(command: string, parameters: Record<string, unknown> = {}): Promise<number | undefined> {
    const kernel = inject(ConsoleKernel) as IoCallingKernel
    if (!(command in kernel.all())) return undefined
    if (kernel.callWithIo)
      return kernel.callWithIo(command, parameters, {
        input: this.consoleInput,
        output: this.consoleOutput,
        interactive: this.interactive,
        verbosity: this.level,
      })
    return kernel.call(command, parameters)
  }
}
