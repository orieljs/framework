import { ConsoleKernel, type Application, type ClosureCommand, type Command } from '@orieljs/contracts'
import { PendingCommand } from '@orieljs/testing'
import { describe, expect, test } from 'vitest'
import { KernelTest } from './support/app'

/** A stand-in for Console's kernel: call() runs a closure that writes to the buffered output. */
class ScriptedKernel implements ConsoleKernel {
  async bootstrap(): Promise<void> {}
  readonly commands = new Map<string, (params: Record<string, unknown>, write: (line: string) => void) => number | void>()
  readonly calls: Array<[string, Record<string, unknown>]> = []
  private last = ''
  async handle(): Promise<number> { return 0 }
  readonly options: unknown[] = []
  async call(command: string, parameters: Record<string, unknown> = {}, options?: { answers?: string[] }): Promise<number> {
    this.options.push(options)
    const run = this.commands.get(command)
    if (run === undefined) throw new Error(`Command "${command}" is not defined.`)
    this.calls.push([command, parameters])
    let output = ''
    const code = run(parameters, (line) => void (output += `${line}\n`)) ?? 0
    this.last = output
    return code
  }
  output(): string { return this.last }
  all(): Record<string, Command> { return {} }
  register(): void {}
  command(): ClosureCommand { throw new Error('unused') }
}

class ConsoleTest extends KernelTest {
  console = new ScriptedKernel()
  protected override defineEnvironment(app: Application): void {
    super.defineEnvironment(app)
    this.console = new ScriptedKernel()
    this.console.commands.set('greet', (params, write) => {
      write(`Hello, ${String(params.name)}!`)
      if (params['--shout'] === true) write('HELLO!')
    })
    this.console.commands.set('fail', (_params, write) => {
      write('Something went wrong')
      return 2
    })
    this.console.commands.set('quiet', () => 0)
    app.instance(ConsoleKernel, this.console)
  }
}

const t = ConsoleTest.boot()

describe('artisan()', () => {
  test('runs through ConsoleKernel.call() when awaited, with Laravel parameters, and checks the output', async () => {
    const code = await t.artisan('greet', { name: 'Ann', '--shout': true }).expectsOutput('Hello, Ann!').expectsOutput('HELLO!').doesntExpectOutput('Bye').expectsOutputToContain('Ann').doesntExpectOutputToContain('Bob').assertExitCode(0).assertSuccessful().assertOk()
    expect(code).toBe(0)
    expect(t.console.calls).toEqual([['greet', { name: 'Ann', '--shout': true }]])
  })

  test('expectsOutput matches whole lines', async () => {
    await expect(t.artisan('greet', { name: 'Ann' }).expectsOutput('Hello')).rejects.toThrow('Output "Hello" was not printed.')
    await expect(t.artisan('greet', { name: 'Ann' }).doesntExpectOutput('Hello, Ann!')).rejects.toThrow('Output "Hello, Ann!" was printed.')
    await expect(t.artisan('greet', { name: 'Ann' }).doesntExpectOutputToContain('Ann')).rejects.toThrow('Output "Ann" was printed.')
    await expect(t.artisan('greet', { name: 'Ann' }).expectsOutputToContain('Bob')).rejects.toThrow('Output does not contain "Bob".')
  })

  test('exit codes', async () => {
    await t.artisan('fail').assertFailed().assertExitCode(2).assertNotExitCode(0)
    await expect(t.artisan('fail').assertSuccessful()).rejects.toThrow('Expected status code 0 but received 2.')
    await expect(t.artisan('greet', { name: 'x' }).assertFailed()).rejects.toThrow('Unexpected status code 0 was received.')
  })

  test('no-argument forms: any output / no output', async () => {
    await t.artisan('quiet').doesntExpectOutput()
    await t.artisan('greet', { name: 'x' }).expectsOutput()
    await expect(t.artisan('quiet').expectsOutput()).rejects.toThrow('The command was expected to print output, but printed nothing.')
    await expect(t.artisan('greet', { name: 'x' }).doesntExpectOutput()).rejects.toThrow('printed output unexpectedly')
  })

  test('the command runs once, however often it is awaited; unknown commands reject', async () => {
    const pending = t.artisan('greet', { name: 'A' })
    expect(pending).toBeInstanceOf(PendingCommand)
    expect(t.console.calls).toEqual([]) // nothing runs until awaited
    await pending
    expect(await pending.run()).toBe(0)
    expect(t.console.calls).toHaveLength(1)
    await expect(t.artisan('nope')).rejects.toThrow('Command "nope" is not defined.')
  })
})

test('withAnswers() hands its answers to the kernel, in order', async () => {
  await t.artisan('greet', { name: 'Ann' }).withAnswers('one').withAnswers('two', 'three')

  expect(t.console.options).toEqual([{ answers: ['one', 'two', 'three'] }])
})
