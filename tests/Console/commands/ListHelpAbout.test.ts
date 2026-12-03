import { availableParallelism } from 'node:os'
import { Application, ConfigRepository } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import {
  AboutCommand,
  BufferedConsoleOutput,
  Command,
  HelpCommand,
  Kernel,
  ListCommand,
  QueuedConsoleInput,
} from '@orieljs/console'
import { warnAtBoot } from '@orieljs/support'
import { beforeEach, describe, expect, test, vi } from 'vitest'

class Greet extends Command {
  override readonly signature = 'greet {name}'
  override description = 'Greets someone'
  override handle() {
    return 0
  }
}
class MakeModel extends Command {
  override readonly signature = 'make:model {name}'
  override description = 'Create a new model class'
  override handle() {
    return 0
  }
}
class MakeController extends Command {
  override readonly signature = 'make:controller {name}'
  override description = 'Create a new controller class'
  override handle() {
    return 0
  }
}

const fakeApp: Pick<Application, 'version' | 'environment'> = {
  version: '0.1.0-alpha.0',
  environment: ((..._envs: string[]) => 'testing') as Application['environment'],
}

let app: Container
let output: BufferedConsoleOutput
let kernel: Kernel

beforeEach(() => {
  app = new Container()
  app.instance(Application, fakeApp as unknown as Application)
  output = new BufferedConsoleOutput()
  kernel = new Kernel(app, { output, input: new QueuedConsoleInput() })
  kernel.register(ListCommand, HelpCommand, Greet, MakeModel, MakeController)
})

describe('ListCommand', () => {
  test('lists every command, grouping namespaced ones under a header line', async () => {
    expect(await kernel.handle(['list'])).toBe(0)
    const lines = output.stdout.trim().split('\n')
    expect(lines).toContain('Available commands:')
    expect(lines.some((l) => l.includes('greet') && l.includes('Greets someone'))).toBe(true)
    expect(lines).toContain(' make')
    expect(lines.some((l) => l.includes('make:controller') && l.includes('Create a new controller class'))).toBe(true)
  })

  test('list shows the global options', async () => {
    expect(await kernel.handle(['list'])).toBe(0)
    const text = output.stdout
    expect(text).toContain('Options:')
    for (const option of ['-h, --help', '-q, --quiet', '-V, --version', '--ansi|--no-ansi', '-n, --no-interaction', '--env[=ENV]', '-v|vv|vvv, --verbose']) {
      expect(text).toContain(option)
    }
    expect(text.indexOf('Options:')).toBeLessThan(text.indexOf('Available commands:'))
  })

  test('filters by namespace', async () => {
    await kernel.handle(['list', 'make'])
    expect(output.stdout).not.toContain('greet')
    expect(output.stdout).toContain('make:model')
    expect(output.stdout).toContain('make:controller')
  })

  test('never crashes with zero or one commands', async () => {
    const bareOutput = new BufferedConsoleOutput()
    const bare = new Kernel(new Container(), { output: bareOutput, input: new QueuedConsoleInput() })
    bare.register(ListCommand)
    expect(await bare.handle(['list'])).toBe(0)
    expect(bareOutput.stdout).toContain('Available commands:')
  })

  test('prints un-namespaced commands before namespaced groups, even when a namespace sorts first alphabetically', async () => {
    class AppSeed extends Command {
      override readonly signature = 'app:seed'
      override description = 'Seed the app'
      override handle() {
        return 0
      }
    }
    class Zebra extends Command {
      override readonly signature = 'zebra'
      override description = 'Un-namespaced, sorts after every namespace alphabetically'
      override handle() {
        return 0
      }
    }
    const localOutput = new BufferedConsoleOutput()
    const localKernel = new Kernel(new Container(), { output: localOutput, input: new QueuedConsoleInput() })
    localKernel.register(ListCommand, AppSeed, Zebra)
    expect(await localKernel.handle(['list'])).toBe(0)
    const lines = localOutput.stdout.trim().split('\n')
    const zebraIndex = lines.findIndex((l) => l.includes('zebra'))
    const groupIndex = lines.findIndex((l) => l === ' app')
    expect(zebraIndex).toBeGreaterThan(-1)
    expect(groupIndex).toBeGreaterThan(-1)
    expect(zebraIndex).toBeLessThan(groupIndex)
  })
})

describe('HelpCommand', () => {
  class WithOptions extends Command {
    override readonly signature = 'mail:send {user : the user id} {--Q|queue=default : the queue}'
    override description = 'Send a mail'
    override handle() {
      return 0
    }
  }

  test('shows description, usage, arguments and options', async () => {
    kernel.register(WithOptions)
    await kernel.handle(['help', 'mail:send'])
    expect(output.stdout).toContain('Description:')
    expect(output.stdout).toContain('Send a mail')
    expect(output.stdout).toContain('Usage:')
    expect(output.stdout).toContain('  mail:send [options] [--] <user>\n')
    expect(output.stdout).toContain('Arguments:')
    expect(output.stdout).toContain('the user id')
    expect(output.stdout).toContain('Options:')
    expect(output.stdout).toContain('-Q, --queue')
    expect(output.stdout).toContain('the queue')
  })

  test('"<command> --help" delegates here', async () => {
    kernel.register(WithOptions)
    expect(await kernel.handle(['mail:send', '--help'])).toBe(0)
    expect(output.stdout).toContain('Send a mail')
    expect(output.stdout).toContain('  mail:send [options] [--] <user>\n')
  })

  test('a command without options has no [options] in its usage line', async () => {
    kernel.register(Greet)
    await kernel.handle(['help', 'greet'])
    expect(output.stdout).toContain('  greet <name>\n')
  })

  test('columns fit the widest argument or option name', async () => {
    class LongOption extends Command {
      override readonly signature = 'long {user : the user id} {--include-soft-deleted-records : also trashed}'
      override description = 'x'
      override handle() {
        return 0
      }
    }
    kernel.register(LongOption)
    await kernel.handle(['help', 'long'])
    expect(output.stdout).toContain('  --include-soft-deleted-records  also trashed\n')
    expect(output.stdout).toContain(`  ${'user'.padEnd('--include-soft-deleted-records'.length)}  the user id\n`)
  })

  test('an unknown command name exits 1 cleanly', async () => {
    expect(await kernel.handle(['help', 'nope'])).toBe(1)
  })

  test('never crashes on a bare app with a single command', async () => {
    const bareOutput = new BufferedConsoleOutput()
    const bare = new Kernel(new Container(), { output: bareOutput, input: new QueuedConsoleInput() })
    bare.register(HelpCommand)
    expect(await bare.handle(['help'])).toBe(0)
    expect(bareOutput.stdout).toContain('Description:')
  })
})

describe('AboutCommand', () => {
  test('prints a table with sensible fallbacks when ConfigRepository is not bound', async () => {
    kernel.register(AboutCommand)
    expect(await kernel.handle(['about'])).toBe(0)
    expect(output.stdout).toContain('Application Name')
    expect(output.stdout).toContain('Oriel')
    expect(output.stdout).toContain('Node Version')
    expect(output.stdout).toContain('Environment')
    expect(output.stdout).toContain('testing')
  })

  test('reads app.name/app.debug/app.url from config when it is bound', async () => {
    const values: Record<string, unknown> = { 'app.name': 'My App', 'app.debug': true, 'app.url': 'http://my-app.test' }
    const fakeConfig: ConfigRepository = {
      has: (key) => key in values,
      get: <T>(key: string, fallback?: T): T => (key in values ? (values[key] as T) : (fallback as T)),
      set: () => {},
      push: () => {},
      all: () => values,
    }
    app.instance(ConfigRepository, fakeConfig)
    kernel.register(AboutCommand)
    await kernel.handle(['about'])
    expect(output.stdout).toContain('My App')
    expect(output.stdout).toContain('true')
    expect(output.stdout).toContain('http://my-app.test')
  })

  test('about shows the processes --workers=auto starts', async () => {
    kernel.register(AboutCommand)
    expect(await kernel.handle(['about'])).toBe(0)
    expect(output.stdout).toMatch(new RegExp(`Workers \\(serve --workers=auto\\)\\s*\\|?\\s*${availableParallelism()}\\b`))
  })

  test('lists the warnings recorded at boot', async () => {
    const booted = { ...fakeApp, bound: () => false } as unknown as Application
    app.instance(Application, booted)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    warnAtBoot(booted, 'The [smtp] mailer needs the nodemailer package.')
    kernel.register(AboutCommand)
    expect(await kernel.handle(['about'])).toBe(0)
    expect(output.stderr).toContain('The [smtp] mailer needs the nodemailer package.')
  })
})
