import { Container, inject } from '@orieljs/container'
import {
  BufferedConsoleOutput,
  Command,
  CommandNotFoundError,
  ConsoleAbortedError,
  InvalidSignatureError,
  Kernel,
  QueuedConsoleInput,
} from '@orieljs/console'
import { join } from 'node:path'
import { ConsoleKernel, token } from '@orieljs/contracts'
import { beforeEach, describe, expect, test } from 'vitest'
import { discoverCommands } from '../../src/Oriel/Console/discover'

class Greet extends Command {
  override readonly signature = 'greet {name}'
  override description = 'Greets someone'
  override handle() {
    this.info(`Hello, ${this.argument('name')}!`)
    return 0
  }
}

class Failing extends Command {
  override readonly signature = 'fails'
  override handle(): number {
    return 3
  }
}

let app: Container
let output: BufferedConsoleOutput
let input: QueuedConsoleInput
let kernel: Kernel

beforeEach(() => {
  app = new Container()
  output = new BufferedConsoleOutput()
  input = new QueuedConsoleInput()
  kernel = new Kernel(app, { output, input })
})

describe('register()/all() with duplicate names', () => {
  test('a class is instantiated and keyed by its signature name', () => {
    kernel.register(Greet)
    expect(kernel.all()).toHaveProperty('greet')
    expect(kernel.all().greet).toBeInstanceOf(Greet)
  })

  test('an instance can be registered directly', () => {
    const instance = new Greet()
    kernel.register(instance)
    expect(kernel.all().greet).toBe(instance)
  })

  test('registering the same name twice: the last one wins, no throw, no duplicate entry', () => {
    class GreetV2 extends Command {
      override readonly signature = 'greet {name}'
      override description = 'v2'
      override handle() {
        return 0
      }
    }
    expect(() => {
      kernel.register(Greet)
      kernel.register(GreetV2)
    }).not.toThrow()
    expect(Object.keys(kernel.all())).toEqual(['greet'])
    expect(kernel.all().greet).toBeInstanceOf(GreetV2)
  })
})

describe('command() closure commands', () => {
  test('the handler runs with a Command as `this` (info/line/warn/error available)', async () => {
    const cmd = kernel.command('salute {name}', function (name) {
      this.info(`saluting ${String(name)}`)
      this.line('a line')
      this.warn('a warning')
      this.error('an error')
    })
    expect(kernel.all().salute).toBe(cmd)
    const code = await kernel.handle(['salute', 'Bob'])
    expect(code).toBe(0)
    expect(output.stdout).toBe('saluting Bob\na line\n')
    expect(output.stderr).toBe('a warning\nan error\n')
  })

  test('purpose() sets the description (the contract ClosureCommand)', () => {
    const cmd = kernel.command('salute', () => {}).purpose('Salutes')
    expect(cmd.description).toBe('Salutes')
  })

  test('the handler can call argument()/option() on `this`', async () => {
    kernel.command('ship {id} {--queue=}', function () {
      this.info(`${String(this.argument('id'))} on ${String(this.option('queue'))}`)
    })
    await kernel.handle(['ship', '7', '--queue', 'high'])
    expect(output.stdout).toBe('7 on high\n')
  })
})

describe('handle()', () => {
  test('runs the named command and returns its exit code', async () => {
    kernel.register(Greet)
    expect(await kernel.handle(['greet', 'Bob'])).toBe(0)
    expect(output.stdout).toBe('Hello, Bob!\n')
  })

  test('a command returning a non-zero code propagates it', async () => {
    kernel.register(Failing)
    expect(await kernel.handle(['fails'])).toBe(3)
  })

  test('a command returning nothing exits 0', async () => {
    class NoReturn extends Command {
      override readonly signature = 'noop'
      override handle() {}
    }
    kernel.register(NoReturn)
    expect(await kernel.handle(['noop'])).toBe(0)
  })

  test('a missing required argument prints a message and exits 1, without throwing', async () => {
    kernel.register(Greet)
    await expect(kernel.handle(['greet'])).resolves.toBe(1)
    expect(output.stderr).toMatch(/missing.*"name"/)
  })

  test('an unknown command exits 1 and suggests the closest match', async () => {
    kernel.register(Greet)
    expect(await kernel.handle(['gret', 'Bob'])).toBe(1)
    expect(output.stderr).toMatch(/"gret" is not defined/)
    expect(output.stderr).toMatch(/Did you mean/)
    expect(output.stderr).toMatch(/greet/)
  })

  test('an unknown command with nothing close still exits cleanly', async () => {
    expect(await kernel.handle(['completely-unrelated-zzz'])).toBe(1)
    expect(output.stderr).toMatch(/not defined/)
    expect(output.stderr).not.toMatch(/Did you mean/)
  })

  test('no arguments at all delegates to "list"', async () => {
    class List extends Command {
      override readonly signature = 'list'
      override handle() {
        this.info('the list output')
        return 0
      }
    }
    kernel.register(List)
    expect(await kernel.handle([])).toBe(0)
    expect(output.stdout).toBe('the list output\n')
  })

  test('--help with a command name delegates to "help" with that name', async () => {
    const seen: Array<string | string[] | undefined> = []
    class Help extends Command {
      override readonly signature = 'help {command_name?}'
      override handle() {
        seen.push(this.argument('command_name'))
        return 0
      }
    }
    kernel.register(Help)
    kernel.register(Greet)
    expect(await kernel.handle(['greet', '--help'])).toBe(0)
    expect(seen).toEqual(['greet'])
  })

  test('the running kernel is bound as ConsoleKernel in the command scope (inject() and Command.call() use it)', async () => {
    kernel.command('who', function () {
      this.info(String(inject(ConsoleKernel) === kernel))
    })
    await kernel.handle(['who'])
    expect(output.stdout).toBe('true\n')
  })

  test('each execution runs in its own scope', async () => {
    const Counter = token<{ id: number }>('Test.Counter')
    let next = 0
    app.scoped(Counter, () => ({ id: ++next }))
    kernel.command('tick', function () {
      this.info(String(inject(Counter).id))
    })
    await kernel.handle(['tick'])
    await kernel.handle(['tick'])
    expect(output.stdout).toBe('1\n2\n')
  })
})

describe('call()', () => {
  test('buffers output instead of writing to the default stream, and output() returns it', async () => {
    kernel.register(Greet)
    const code = await kernel.call('greet', { name: 'Alice' })
    expect(code).toBe(0)
    expect(output.stdout).toBe('')
    expect(kernel.output()).toBe('Hello, Alice!\n')
  })

  test('"--name" style keys become options', async () => {
    class WithOption extends Command {
      override readonly signature = 'opt {--force}'
      override handle() {
        this.info(String(this.option('force')))
        return 0
      }
    }
    kernel.register(WithOption)
    await kernel.call('opt', { '--force': true })
    expect(kernel.output()).toBe('true\n')
  })

  test('false, null and undefined parameters are skipped, so options keep their defaults', async () => {
    kernel.command('opts {--force} {--path=} {--database=sqlite}', function () {
      this.info(JSON.stringify(this.options()))
    })
    await kernel.call('opts', { '--force': false, '--path': undefined, '--database': null })
    expect(kernel.output()).toBe('{"force":false,"database":"sqlite"}\n')
    await kernel.call('opts', { '--force': 0, '--path': '' })
    expect(kernel.output()).toBe('{"force":false,"path":"","database":"sqlite"}\n')
  })

  test('parameters are coerced to the declared option and argument shapes', async () => {
    kernel.command('ids {names?*} {--id=*} {--force} {--path=}', function () {
      this.info(JSON.stringify({ ...this.arguments(), ...this.options() }))
    })
    await kernel.call('ids', { '--id': '5', names: 'bob' })
    expect(kernel.output()).toBe('{"names":["bob"],"id":["5"],"force":false}\n')
    await kernel.call('ids', { '--id': [1, 2], '--force': 'yes', '--path': 42 })
    expect(kernel.output()).toBe('{"names":[],"id":["1","2"],"force":true,"path":"42"}\n')
    await kernel.call('ids', { '--force': 1, '--path': true })
    expect(kernel.output()).toBe('{"names":[],"id":[],"force":true}\n')
  })

  test('an undeclared option throws InvalidSignatureError', async () => {
    kernel.command('plain', () => {})
    await expect(kernel.call('plain', { '--x': true })).rejects.toThrow(InvalidSignatureError)
    await expect(kernel.call('plain', { '--x': 'a' })).rejects.toThrow('The "--x" option does not exist.')
  })

  test('an unknown command throws CommandNotFoundError with suggestions attached', async () => {
    kernel.register(Greet)
    const error = await kernel.call('gret').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(CommandNotFoundError)
    expect((error as CommandNotFoundError).suggestions).toContain('greet')
  })
})

describe('nested calls through Command.call()', () => {
  class Parent extends Command {
    override readonly signature = 'parent'
    override async handle() {
      this.info('parent')
      return (await this.call('greet', { name: 'Child' })) ?? 1
    }
  }

  test('the nested command writes to the terminal output of handle()', async () => {
    kernel.register(Greet, Parent)
    expect(await kernel.handle(['parent'])).toBe(0)
    expect(output.stdout).toBe('parent\nHello, Child!\n')
  })

  test('under call(), the nested output lands in the same buffer', async () => {
    kernel.register(Greet, Parent)
    expect(await kernel.call('parent')).toBe(0)
    expect(kernel.output()).toBe('parent\nHello, Child!\n')
    expect(output.stdout).toBe('')
  })
})

describe('per-run command state', () => {
  test('concurrent runs of one registered command each see their own arguments and options', async () => {
    class Report extends Command {
      override readonly signature = 'report {--team=}'
      override async handle() {
        const team = this.option('team')
        await new Promise((resolve) => setTimeout(resolve, team === 'a' ? 10 : 1))
        this.info(`${String(team)}:${String(this.option('team'))}`)
        return 0
      }
    }
    kernel.register(Report)
    const instance = kernel.all().report
    await Promise.all([kernel.handle(['report', '--team=a']), kernel.handle(['report', '--team=b'])])
    expect(output.stdout.split('\n').filter(Boolean).sort()).toEqual(['a:a', 'b:b'])
    expect(kernel.all().report).toBe(instance)
  })
})

describe('the default input', () => {
  test('is closed once the outermost command finishes, not after a nested one', async () => {
    const events: string[] = []
    const closable = {
      question: async () => 'x',
      close: () => void events.push('close'),
    }
    const k = new Kernel(app, { output, input: closable })
    k.command('inner', () => void events.push('inner'))
    k.command('outer', async function () {
      await k.handle(['inner'])
      events.push('outer')
    })
    await k.handle(['outer'])
    expect(events).toEqual(['inner', 'outer', 'close'])
  })
})

class Asks extends Command {
  override readonly signature = 'asks'
  override async handle() {
    this.line(`secret: ${await this.secret('Password')}`)
    this.line(`name: ${await this.ask('Name')}`)
    return 0
  }
}

describe('commands that ask', () => {
  test('Ctrl-C at a prompt exits 130 without a stack trace', async () => {
    const stopped = new Kernel(app, {
      output,
      input: {
        question: async () => {
          throw new ConsoleAbortedError()
        },
      },
    })
    stopped.register(Asks)

    await expect(stopped.handle(['asks'])).resolves.toBe(130)

    expect(output.stderr).toBe('Aborted.\n')
  })

  test('call() answers questions with the answers it is given, in order', async () => {
    kernel.register(Asks)

    await expect(kernel.call('asks', {}, { answers: ['s3cret', 'Ada'] })).resolves.toBe(0)

    expect(kernel.output()).toContain('secret: s3cret')
    expect(kernel.output()).toContain('name: Ada')
  })

  test('a question beyond the answers fails with the queue\'s message', async () => {
    kernel.register(Asks)

    await expect(kernel.call('asks', {}, { answers: ['s3cret'] })).rejects.toThrow('QueuedConsoleInput ran out of answers.')
  })
})

class Private extends Command {
  override readonly signature = 'private {name}'
  #calls = 0

  #greet(): string {
    this.#calls++
    return `Hello, ${this.argument('name')}, call ${this.#calls}`
  }

  override handle() {
    this.line(this.#greet())
    return 0
  }
}

class Slow extends Command {
  override readonly signature = 'slow {name}'

  override async handle() {
    const name = this.argument('name')
    await new Promise((resolve) => setTimeout(resolve, name === 'first' ? 20 : 1))
    output.write(`${String(this.argument('name'))} saw ${String(name)}\n`)
    return 0
  }
}

describe('the object a command runs on', () => {
  test('a command class with #private fields and methods runs', async () => {
    kernel.register(Private)

    await expect(kernel.call('private', { name: 'Ann' })).resolves.toBe(0)

    expect(kernel.output()).toContain('Hello, Ann, call 1')
  })

  test('a discovered command with #private runs', async () => {
    await discoverCommands(kernel, join(import.meta.dirname, 'fixtures/private-commands'))

    await expect(kernel.call('private:greet', { name: 'Ann' })).resolves.toBe(0)

    expect(kernel.output()).toContain('Hello, Ann!')
  })

  test('each run of a class-registered command gets a fresh instance', async () => {
    kernel.register(Private)

    await kernel.call('private', { name: 'Ann' })
    await kernel.call('private', { name: 'Bo' })

    expect(kernel.output()).toContain('Hello, Bo, call 1')
  })

  test('a command class resolves inject() in the run, not at registration', async () => {
    const Greeting = token<string>('test.greeting')
    class Injects extends Command {
      override readonly signature = 'injects'
      readonly greeting = app.bound(Greeting) ? inject(Greeting) : 'none'
      override handle() {
        this.line(this.greeting)
        return 0
      }
    }
    kernel.register(Injects)
    app.instance(Greeting, 'bound after registering')

    await kernel.call('injects')

    expect(kernel.output()).toContain('bound after registering')
  })

  test('two concurrent runs of one command keep their own arguments', async () => {
    kernel.register(Slow)

    await Promise.all([kernel.call('slow', { name: 'first' }), kernel.call('slow', { name: 'second' })])

    expect(output.stdout).toContain('first saw first')
    expect(output.stdout).toContain('second saw second')
  })

  test('so do two concurrent runs of a command registered as an instance', async () => {
    kernel.register(new Slow())

    await Promise.all([kernel.call('slow', { name: 'first' }), kernel.call('slow', { name: 'second' })])

    expect(output.stdout).toContain('first saw first')
    expect(output.stdout).toContain('second saw second')
  })
})

describe('global options', () => {
  class Migrate extends Command {
    override readonly signature = 'migrate {--force}'
    override handle() {
      this.info(`migrated${this.option('force') ? ' (forced)' : ''}`)
      return 0
    }
  }
  class Quiz extends Command {
    override readonly signature = 'quiz'
    override async handle() {
      const name = await this.ask('Name', 'Ann')
      const sure = await this.confirm('Sure?', true)
      const pick = await this.choice('Pick one', ['a', 'b'], 1)
      this.info(`${name} ${sure} ${pick}`)
      return 0
    }
  }
  class Password extends Command {
    override readonly signature = 'password'
    override async handle() {
      this.info(`got ${await this.secret('New password')}`)
      return 0
    }
  }
  class Noisy extends Command {
    override readonly signature = 'noisy'
    override handle() {
      this.info('info')
      this.line('line')
      this.comment('comment')
      this.warn('warn')
      this.table(['a'], [['1']])
      this.error('error')
      return 0
    }
  }
  class Loud extends Command {
    override readonly signature = 'loud'
    override handle() {
      this.line(String(this.verbosity()))
      return 0
    }
  }
  class Deploy extends Command {
    override readonly signature = 'deploy {--env= : Where to deploy}'
    override handle() {
      this.info(`to ${this.option('env')}`)
      return 0
    }
  }
  class Run extends Command {
    override readonly signature = 'run {args*}'
    override handle() {
      this.info((this.argument('args') as string[]).join(' '))
      return 0
    }
  }
  class Parent extends Command {
    override readonly signature = 'parent'
    override async handle() {
      return (await this.call('quiz')) ?? 1
    }
  }

  beforeEach(() => kernel.register(Migrate, Quiz, Password, Noisy, Loud, Deploy, Run, Parent, Greet))

  test('migrate --force --no-interaction runs', async () => {
    expect(await kernel.handle(['migrate', '--force', '--no-interaction'])).toBe(0)
    expect(output.combined).toBe('migrated (forced)\n')
    expect(await kernel.handle(['-n', 'migrate'])).toBe(0)
  })

  test('-n: ask() and confirm() take their defaults, choice() its default', async () => {
    expect(await kernel.handle(['quiz', '-n'])).toBe(0)
    expect(output.stdout.trim().split('\n').at(-1)).toBe('Ann true b')
  })

  test('-n: secret() fails the command with exit 1 and names the question', async () => {
    expect(await kernel.handle(['password', '--no-interaction'])).toBe(1)
    expect(output.stderr).toBe('The "New password" question needs an answer, which --no-interaction can\'t give.\n')
    expect(output.stdout).toBe('')
  })

  test('-q prints only errors', async () => {
    expect(await kernel.handle(['noisy', '-q'])).toBe(0)
    expect([output.stdout, output.stderr]).toEqual(['', 'error\n'])
    expect(await kernel.handle(['noisy', '--quiet'])).toBe(0)
    expect(output.stdout).toBe('')
  })

  test('-v, -vv and -vvv give verbosity() 1, 2 and 3; -q gives -1', async () => {
    for (const flag of [[], ['-v'], ['-vv'], ['-vvv'], ['--verbose'], ['-q']]) await kernel.handle(['loud', ...flag])
    expect(output.stdout).toBe('0\n1\n2\n3\n1\n')
    const quiet = new BufferedConsoleOutput()
    let level: number | undefined
    class Peek extends Command {
      override readonly signature = 'peek'
      override handle() {
        level = this.verbosity()
        return 0
      }
    }
    const peeking = new Kernel(app, { output: quiet, input })
    peeking.register(Peek)
    await peeking.handle(['peek', '-q'])
    expect(level).toBe(-1)
  })

  test('-V and --version print "Oriel Framework <app.version>" and run nothing', async () => {
    const versioned = new Kernel(Object.assign(new Container(), { version: '0.1.0-alpha.16' }), { output, input })
    versioned.register(Greet)
    expect(await versioned.handle(['-V'])).toBe(0)
    expect(await versioned.handle(['greet', 'Ann', '--version'])).toBe(0)
    expect(output.stdout).toBe('Oriel Framework 0.1.0-alpha.16\nOriel Framework 0.1.0-alpha.16\n')
  })

  test('a command that declares --env keeps it', async () => {
    expect(await kernel.handle(['deploy', '--env=production'])).toBe(0)
    expect(output.stdout).toBe('to production\n')
  })

  test('global options after -- reach the command as arguments', async () => {
    expect(await kernel.handle(['run', '--', '-n', '-q', '--env=x'])).toBe(0)
    expect(output.stdout).toBe('-n -q --env=x\n')
  })

  test('call() accepts --no-interaction and --quiet', async () => {
    expect(await kernel.call('quiz', { '--no-interaction': true })).toBe(0)
    expect(kernel.output().trim().split('\n').at(-1)).toBe('Ann true b')
    expect(await kernel.call('noisy', { '--quiet': true })).toBe(0)
    expect(kernel.output()).toBe('error\n')
  })

  test('a nested this.call() keeps -n and -q', async () => {
    expect(await kernel.handle(['parent', '-n'])).toBe(0)
    expect(output.stdout.trim().split('\n').at(-1)).toBe('Ann true b')
    output = new BufferedConsoleOutput()
    const quietKernel = new Kernel(app, { output, input })
    quietKernel.register(Quiz, Parent)
    expect(await quietKernel.handle(['parent', '-n', '-q'])).toBe(0)
    expect(output.combined).toBe('')
  })
})
