import type {
  ClosureCommand as ClosureCommandContract,
  Command as CommandContract,
  CommandContext,
  ConsoleKernel as ConsoleKernelContract,
} from '@orieljs/contracts'
import { ConsoleKernel } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import {
  BufferedConsoleOutput,
  Command,
  parseSignature,
  QueuedConsoleInput,
  resolveArguments,
  resolveOptions,
} from '@orieljs/console'
import { afterEach, describe, expect, test } from 'vitest'

class Greet extends Command {
  override readonly signature = 'greet {name} {--Q|queue=default} {--force} {--id=*}'
  override description = 'Greets someone'
  override handle() {
    this.info(`Hello, ${this.argument('name')}!`)
    return 0
  }
}

function bound(
  cmd: Command,
  argv: Record<string, string | string[]>,
  options: Record<string, string | string[] | true>,
  io?: { input?: QueuedConsoleInput; output?: BufferedConsoleOutput },
) {
  const signature = parseSignature(cmd.signature)
  const output = io?.output ?? new BufferedConsoleOutput()
  const input = io?.input ?? new QueuedConsoleInput()
  cmd.bind(
    resolveArguments(signature, { arguments: argv, options: {} }),
    resolveOptions(signature, { arguments: {}, options }),
    { input, output },
  )
  return { output, input }
}

describe('argument()/arguments()', () => {
  test('argument() returns the bound value; arguments() returns all of them', () => {
    const cmd = new Greet()
    bound(cmd, { name: 'Bob' }, {})
    expect(cmd.argument('name')).toBe('Bob')
    expect(cmd.arguments()).toEqual({ name: 'Bob' })
  })

  test('an undeclared argument name is undefined', () => {
    const cmd = new Greet()
    bound(cmd, { name: 'Bob' }, {})
    expect(cmd.argument('nope')).toBeUndefined()
  })
})

describe('option()/options()', () => {
  test('a flag option not passed is false', () => {
    const cmd = new Greet()
    bound(cmd, { name: 'Bob' }, {})
    expect(cmd.option('force')).toBe(false)
  })

  test('a flag option passed is true', () => {
    const cmd = new Greet()
    bound(cmd, { name: 'Bob' }, { force: true })
    expect(cmd.option('force')).toBe(true)
  })

  test('a value option not passed falls back to its declared default', () => {
    const cmd = new Greet()
    bound(cmd, { name: 'Bob' }, {})
    expect(cmd.option('queue')).toBe('default')
  })

  test('a value option passed overrides the default', () => {
    const cmd = new Greet()
    bound(cmd, { name: 'Bob' }, { queue: 'high' })
    expect(cmd.option('queue')).toBe('high')
  })

  test('an array option not passed is an empty array', () => {
    const cmd = new Greet()
    bound(cmd, { name: 'Bob' }, {})
    expect(cmd.option('id')).toEqual([])
  })

  test('an array option passed twice accumulates', () => {
    const cmd = new Greet()
    bound(cmd, { name: 'Bob' }, { id: ['1', '2'] })
    expect(cmd.option('id')).toEqual(['1', '2'])
  })

  test('a value option with no default that was not passed is undefined', () => {
    class NoDefault extends Command {
      override readonly signature = 'x {--queue=}'
      override handle() {}
    }
    const cmd = new NoDefault()
    bound(cmd, {}, {})
    expect(cmd.option('queue')).toBeUndefined()
  })

  test('an option not declared on the signature at all is undefined', () => {
    const cmd = new Greet()
    bound(cmd, { name: 'Bob' }, {})
    expect(cmd.option('nonexistent')).toBeUndefined()
  })

  test('options() returns every declared option, resolved', () => {
    const cmd = new Greet()
    bound(cmd, { name: 'Bob' }, {})
    expect(cmd.options()).toEqual({ queue: 'default', force: false, id: [] })
  })
})

describe('output helpers', () => {
  test('a Command is the contract CommandContext (the `this` of closure commands)', () => {
    const context: CommandContext = new Greet()
    expect(typeof context.info).toBe('function')
  })

  test('info/line/comment go to stdout; warn/error go to stderr', () => {
    const cmd = new Greet()
    const { output } = bound(cmd, { name: 'Bob' }, {})
    cmd.info('info')
    cmd.line('line')
    cmd.comment('comment')
    cmd.warn('warn')
    cmd.error('error')
    cmd.newLine()
    expect(output.stdout).toBe('info\nline\ncomment\n\n')
    expect(output.stderr).toBe('warn\nerror\n')
  })

  test('table() pads columns and draws borders', () => {
    const cmd = new Greet()
    const { output } = bound(cmd, { name: 'Bob' }, {})
    cmd.table(
      ['Name', 'Age'],
      [
        ['Bob', '30'],
        ['Alexandra', '5'],
      ],
    )
    expect(output.stdout).toBe(
      '+-----------+-----+\n' +
        '| Name      | Age |\n' +
        '+-----------+-----+\n' +
        '| Bob       | 30  |\n' +
        '| Alexandra | 5   |\n' +
        '+-----------+-----+\n',
    )
  })

  test('handle() runs and returns the exit code', () => {
    const cmd = new Greet()
    const { output } = bound(cmd, { name: 'Bob' }, {})
    expect(cmd.handle()).toBe(0)
    expect(output.stdout).toBe('Hello, Bob!\n')
  })
})

describe('interactive prompts, via QueuedConsoleInput (testable without a TTY)', () => {
  test('ask() returns the answer, or the default when blank', async () => {
    const cmd = new Greet()
    const {} = bound(cmd, { name: 'Bob' }, {}, { input: new QueuedConsoleInput(['Alice', '']) })
    await expect(cmd.ask('Name?')).resolves.toBe('Alice')
    await expect(cmd.ask('Name?', 'Anon')).resolves.toBe('Anon')
  })

  test('confirm() accepts y/yes, defaults on a blank answer', async () => {
    const cmd = new Greet()
    bound(cmd, { name: 'Bob' }, {}, { input: new QueuedConsoleInput(['y', '', 'no']) })
    await expect(cmd.confirm('Sure?')).resolves.toBe(true)
    await expect(cmd.confirm('Sure?', true)).resolves.toBe(true)
    await expect(cmd.confirm('Sure?')).resolves.toBe(false)
  })

  test('choice() accepts the label or its index, and rejects anything else', async () => {
    const cmd = new Greet()
    bound(cmd, { name: 'Bob' }, {}, { input: new QueuedConsoleInput(['red', '1', 'bogus']) })
    await expect(cmd.choice('Colour?', ['red', 'blue'])).resolves.toBe('red')
    await expect(cmd.choice('Colour?', ['red', 'blue'])).resolves.toBe('blue')
    await expect(cmd.choice('Colour?', ['red', 'blue'])).rejects.toThrow(/not a valid choice/)
  })

  test('secret() asks hidden and returns the answer untrimmed', async () => {
    const calls: unknown[] = []
    class Recording extends QueuedConsoleInput {
      override question(prompt: string, options?: { hidden?: boolean }) {
        calls.push({ prompt, options })
        return super.question(prompt, options)
      }
    }
    const cmd = new Greet()
    bound(cmd, { name: 'Bob' }, {}, { input: new Recording([' spaced ']) })

    await expect(cmd.secret('Password')).resolves.toBe(' spaced ')

    expect(calls).toEqual([{ prompt: 'Password: ', options: { hidden: true } }])
  })

  test('secret() reads through the same injectable stream as ask()', async () => {
    const cmd = new Greet()
    bound(cmd, { name: 'Bob' }, {}, { input: new QueuedConsoleInput(['s3cret']) })
    await expect(cmd.secret('Password?')).resolves.toBe('s3cret')
  })
})

describe('call() (the nested command writes through the same info/line/warn/error output)', () => {
  afterEach(() => Container.setInstance(undefined))

  test('calls another command through the kernel only if it is registered', async () => {
    const seen: string[] = []
    const fakeKernel: ConsoleKernelContract = {
      handle: async () => 0,
      call: async (name) => {
        seen.push(name)
        return 0
      },
      output: () => '',
      all: () => ({ 'other:command': {} as CommandContract }),
      register: () => {},
      command: () => ({}) as ClosureCommandContract,
      bootstrap: async () => {},
    }
    class Caller extends Command {
      override readonly signature = 'caller'
      override async handle() {
        const ranKnown = await this.call('other:command')
        const ranUnknown = await this.call('missing:command')
        return ranKnown === 0 && ranUnknown === undefined ? 0 : 1
      }
    }
    const container = new Container()
    container.instance(ConsoleKernel, fakeKernel)
    const cmd = new Caller()
    bound(cmd, {}, {})
    const code = await container.run(() => cmd.handle())
    expect(code).toBe(0)
    expect(seen).toEqual(['other:command'])
  })
})
