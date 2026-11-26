import { Container } from '@orieljs/container'
import { BufferedConsoleOutput, Kernel, QueuedConsoleInput, TestCommand, type SpawnResult } from '@orieljs/console'
import { describe, expect, test } from 'vitest'

function run(command: TestCommand, argv: string[] = ['test'], output = new BufferedConsoleOutput()) {
  const kernel = new Kernel(new Container(), { output, input: new QueuedConsoleInput() })
  kernel.register(command)
  return kernel.handle(argv)
}

/** A child process that exits with `code`, or fails to start with `error`. */
function child(code: number | null, error?: Error): SpawnResult {
  return {
    on(event: 'exit' | 'error', listener: (value: never) => void) {
      if (event === 'error' && error) (listener as (error: Error) => void)(error)
      if (event === 'exit' && !error) (listener as (code: number | null) => void)(code)
      return undefined
    },
  }
}

describe('TestCommand', () => {
  test('spawns "npx vitest run", resolving with its exit code', async () => {
    const calls: Array<[string, string[]]> = []
    const code = await run(
      new TestCommand(
        (command, args) => {
          calls.push([command, args])
          return child(0)
        },
        () => false,
      ),
    )
    expect(code).toBe(0)
    expect(calls).toEqual([['npx', ['vitest', 'run']]])
  })

  test('under Bun it runs Vitest on Bun, so a Bun app needs no Node driver', async () => {
    const calls: Array<[string, string[]]> = []
    await run(
      new TestCommand(
        (command, args) => {
          calls.push([command, args])
          return child(0)
        },
        () => true,
      ),
      ['test', '--filter=login'],
    )
    expect(calls).toEqual([['bun', ['--bun', 'vitest', 'run', '--testNamePattern', 'login']]])
  })

  test('--filter adds --testNamePattern', async () => {
    const calls: Array<[string, string[]]> = []
    const kernel = new Kernel(new Container(), { output: new BufferedConsoleOutput(), input: new QueuedConsoleInput() })
    kernel.register(
      new TestCommand(
        (command, args) => {
          calls.push([command, args])
          return child(0)
        },
        () => false,
      ),
    )
    await kernel.handle(['test', '--filter=Login'])
    expect(calls[0]![1]).toEqual(['vitest', 'run', '--testNamePattern', 'Login'])
  })

  test('a non-zero exit code propagates', async () => {
    const code = await run(new TestCommand(() => child(1)))
    expect(code).toBe(1)
  })

  test('a spawn error exits 1 and prints the error', async () => {
    const output = new BufferedConsoleOutput()
    const code = await run(new TestCommand(() => child(null, new Error('spawn npx ENOENT'))), ['test'], output)
    expect(code).toBe(1)
    expect(output.stderr).toContain('spawn npx ENOENT')
  })

  test('file paths are passed on to vitest', async () => {
    const calls: string[][] = []
    const command = new TestCommand(
      (_command, args) => {
        calls.push(args)
        return child(0)
      },
      () => false,
    )
    expect(await run(command, ['test', 'tests/Feature/LoginTest.test.ts', 'tests/Unit'])).toBe(0)
    expect(calls).toEqual([['vitest', 'run', 'tests/Feature/LoginTest.test.ts', 'tests/Unit']])
  })

  test('everything after -- is passed on to vitest, including flags', async () => {
    const calls: string[][] = []
    const command = new TestCommand(
      (_command, args) => {
        calls.push(args)
        return child(0)
      },
      () => false,
    )
    expect(await run(command, ['test', '--filter=Login', '--', '--coverage', '--help'])).toBe(0)
    expect(calls).toEqual([['vitest', 'run', '--testNamePattern', 'Login', '--coverage', '--help']])
  })

  function recording() {
    const calls: string[][] = []
    const command = new TestCommand(
      (_command, args) => {
        calls.push(args)
        return child(0)
      },
      () => false,
    )
    return { calls, command }
  }

  test('test --coverage runs vitest run --coverage', async () => {
    const { calls, command } = recording()
    expect(await run(command, ['test', '--coverage'])).toBe(0)
    expect(calls).toEqual([['vitest', 'run', '--coverage']])
  })

  test('unknown options keep their place among paths', async () => {
    const { calls, command } = recording()
    expect(await run(command, ['test', '--reporter', 'dot', 'tests/Unit', '--bail=1'])).toBe(0)
    expect(calls).toEqual([['vitest', 'run', '--reporter', 'dot', 'tests/Unit', '--bail=1']])
  })

  test('-t "name" reaches vitest', async () => {
    const { calls, command } = recording()
    expect(await run(command, ['test', '-t', 'signs in'])).toBe(0)
    expect(calls).toEqual([['vitest', 'run', '-t', 'signs in']])
  })

  test("--filter is still Oriel's", async () => {
    const { calls, command } = recording()
    expect(await run(command, ['test', '--filter', 'Login', '--coverage'])).toBe(0)
    expect(calls).toEqual([['vitest', 'run', '--testNamePattern', 'Login', '--coverage']])
  })
})
