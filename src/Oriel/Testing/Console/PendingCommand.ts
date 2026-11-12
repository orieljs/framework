import { ConsoleKernel, type Application } from '@orieljs/contracts'
import { assert } from '../assert'

type Check = (output: string, lines: string[], exitCode: number) => void

/**
 * Laravel's PendingCommand: `await t.artisan('inspire').expectsOutput('…').assertExitCode(0)`.
 * It runs through ConsoleKernel.call() when awaited (or run()), then checks every expectation against the
 * buffered output (stdout then stderr, as ConsoleKernel.output() returns it) and the exit code.
 *
 * The result must be awaited (or run() called): unlike Laravel, where the command runs when the
 * PendingCommand is destroyed, nothing runs here until then, so an un-awaited `t.artisan(...)` never runs
 * and checks nothing.
 */
export class PendingCommand implements PromiseLike<number> {
  private readonly answers: string[] = []
  private readonly checks: Check[] = []
  private result: Promise<number> | undefined

  constructor(
    private readonly app: Application,
    readonly command: string,
    readonly parameters: Record<string, unknown> = {},
  ) {}

  /** A line of output equals `line` exactly; with no argument, the command printed something. */
  expectsOutput(line?: string): this {
    this.checks.push((output, lines) => {
      if (line === undefined) assert(output !== '', 'The command was expected to print output, but printed nothing.')
      else assert(lines.includes(line), `Output "${line}" was not printed.\n\nOutput:\n${output}`, { actual: output, expected: line })
    })
    return this
  }

  /** No line equals `line`; with no argument, the command printed nothing at all. */
  doesntExpectOutput(line?: string): this {
    this.checks.push((output, lines) => {
      if (line === undefined) assert(output === '', `The command printed output unexpectedly:\n${output}`, { actual: output, expected: '' })
      else assert(!lines.includes(line), `Output "${line}" was printed.`)
    })
    return this
  }

  expectsOutputToContain(text: string): this {
    this.checks.push((output) => assert(output.includes(text), `Output does not contain "${text}".\n\nOutput:\n${output}`, { actual: output, expected: text }))
    return this
  }

  doesntExpectOutputToContain(text: string): this {
    this.checks.push((output) => assert(!output.includes(text), `Output "${text}" was printed.`))
    return this
  }

  assertExitCode(code: number): this {
    this.checks.push((_output, _lines, exitCode) =>
      assert(exitCode === code, `Expected status code ${code} but received ${exitCode}.`, { actual: exitCode, expected: code }),
    )
    return this
  }

  assertNotExitCode(code: number): this {
    this.checks.push((_output, _lines, exitCode) => assert(exitCode !== code, `Unexpected status code ${code} was received.`))
    return this
  }

  assertSuccessful(): this {
    return this.assertExitCode(0)
  }

  assertOk(): this {
    return this.assertSuccessful()
  }

  assertFailed(): this {
    return this.assertNotExitCode(0)
  }

  /** Answers the command's questions (ask(), secret(), confirm(), choice()), in order. A question beyond them fails. */
  withAnswers(...answers: string[]): this {
    this.answers.push(...answers)
    return this
  }

  /** Runs the command once and checks the expectations; resolves to the exit code. */
  run(): Promise<number> {
    return (this.result ??= this.execute())
  }

  then<R1 = number, R2 = never>(
    onfulfilled?: ((value: number) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): Promise<R1 | R2> {
    return this.run().then(onfulfilled, onrejected)
  }

  private async execute(): Promise<number> {
    if (!this.app.bound(ConsoleKernel)) throw new Error(`Cannot run [${this.command}]: the Console component (ConsoleKernel) is not registered.`)
    const kernel = this.app.make(ConsoleKernel)
    const exitCode = await kernel.call(this.command, this.parameters, { answers: this.answers })
    const output = kernel.output()
    const lines = output.split('\n').map((line) => line.replace(/\r$/, ''))
    for (const check of this.checks) check(output, lines, exitCode)
    return exitCode
  }
}
