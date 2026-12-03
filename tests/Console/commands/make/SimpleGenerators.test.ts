import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import {
  BufferedConsoleOutput,
  Command,
  Kernel,
  MakeCastCommand,
  MakeCommandCommand,
  MakeEventCommand,
  MakeFactoryCommand,
  MakeJobCommand,
  MakeListenerCommand,
  MakeMailCommand,
  MakeMiddlewareCommand,
  MakeNotificationCommand,
  MakeObserverCommand,
  MakePolicyCommand,
  MakeProviderCommand,
  MakeRequestCommand,
  MakeRuleCommand,
  MakeSeederCommand,
  QueuedConsoleInput,
} from '@orieljs/console'
import { AccessGate } from '@orieljs/auth'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

let base: string
let app: Container

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'oriel-console-'))
  app = new Container()
  app.instance(Application, {
    appPath: (p = '') => join(base, 'app', p),
    bootstrapPath: (p = '') => join(base, 'bootstrap', p),
    databasePath: (p = '') => join(base, 'database', p),
    resourcePath: (p = '') => join(base, 'resources', p),
  } as unknown as Application)
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

const cases: Array<{ name: string; Command: new () => Command; argv: string[]; file: string; contains: string[] }> = [
  {
    name: 'middleware',
    Command: MakeMiddlewareCommand,
    argv: ['make:middleware', 'EnsureTokenIsValid'],
    file: 'app/Http/Middleware/EnsureTokenIsValid.ts',
    contains: [`from '@orieljs/framework/contracts'`, 'class EnsureTokenIsValid', 'implements Middleware'],
  },
  {
    name: 'request',
    Command: MakeRequestCommand,
    argv: ['make:request', 'StorePost'],
    file: 'app/Http/Requests/StorePostRequest.ts',
    contains: [
      `import { FormRequest } from '@orieljs/framework'`,
      'class StorePostRequest extends FormRequest',
      // No return type and `as const`, so validate() can type the data from the rules.
      '  rules() {\n    return {} as const\n  }',
    ],
  },
  {
    name: 'command',
    Command: MakeCommandCommand,
    argv: ['make:command', 'SendEmails', '--command=emails:send'],
    file: 'app/Console/Commands/SendEmails.ts',
    contains: [`import { Command } from '@orieljs/framework'`, 'class SendEmails extends Command', `signature = 'emails:send'`],
  },
  {
    name: 'event',
    Command: MakeEventCommand,
    argv: ['make:event', 'OrderShipped'],
    file: 'app/Events/OrderShipped.ts',
    contains: ['class OrderShipped'],
  },
  {
    name: 'listener with --event (imports the event and declares listensTo for discovery)',
    Command: MakeListenerCommand,
    argv: ['make:listener', 'SendShipmentNotification', '--event=OrderShipped'],
    file: 'app/Listeners/SendShipmentNotification.ts',
    contains: [
      `import { OrderShipped } from '../Events/OrderShipped'`,
      'static listensTo = OrderShipped',
      '_event: OrderShipped',
    ],
  },
  {
    name: 'listener without --event',
    Command: MakeListenerCommand,
    argv: ['make:listener', 'Admin/AuditLogin'],
    file: 'app/Listeners/Admin/AuditLogin.ts',
    contains: ['// static listensTo = OrderShipped', '_event: unknown'],
  },
  {
    name: 'job (queued, like ShouldQueue)',
    Command: MakeJobCommand,
    argv: ['make:job', 'ProcessPodcast'],
    file: 'app/Jobs/ProcessPodcast.ts',
    contains: [`import { Queueable } from '@orieljs/framework'`, 'class ProcessPodcast extends Queueable'],
  },
  {
    name: 'job --sync',
    Command: MakeJobCommand,
    argv: ['make:job', 'PruneFiles', '--sync'],
    file: 'app/Jobs/PruneFiles.ts',
    contains: [`import { Dispatchable } from '@orieljs/framework'`, 'class PruneFiles extends Dispatchable'],
  },
  {
    name: 'mail',
    Command: MakeMailCommand,
    argv: ['make:mail', 'OrderShipped'],
    file: 'app/Mail/OrderShipped.ts',
    contains: [
      'class OrderShipped extends Mailable',
      'override async envelope()',
      `subject: 'Order Shipped'`,
      `view: 'mail.order-shipped'`,
    ],
  },
  {
    name: 'notification',
    Command: MakeNotificationCommand,
    argv: ['make:notification', 'InvoicePaid'],
    file: 'app/Notifications/InvoicePaid.ts',
    contains: [
      `import { MailMessage, Notification, url } from '@orieljs/framework'`,
      'class InvoicePaid extends Notification',
      'toMail(',
      'toArray(',
    ],
  },
  {
    name: 'policy',
    Command: MakePolicyCommand,
    argv: ['make:policy', 'Post'],
    file: 'app/Policies/PostPolicy.ts',
    contains: ['class PostPolicy'],
  },
  {
    name: 'provider',
    Command: MakeProviderCommand,
    argv: ['make:provider', 'Payment'],
    file: 'app/Providers/PaymentServiceProvider.ts',
    contains: [`import { ServiceProvider } from '@orieljs/framework'`, 'extends ServiceProvider'],
  },
  {
    name: 'seeder (lives under database/, not app/; db:seed loads the default export)',
    Command: MakeSeederCommand,
    argv: ['make:seeder', 'User'],
    file: 'database/seeders/UserSeeder.ts',
    contains: [`import { Seeder } from '@orieljs/framework'`, 'export default class UserSeeder extends Seeder'],
  },
  {
    name: 'factory (lives under database/, not app/; the model comes from the name)',
    Command: MakeFactoryCommand,
    argv: ['make:factory', 'User'],
    file: 'database/factories/UserFactory.ts',
    contains: [
      `import { User } from '../../app/Models/User'`,
      'export default class UserFactory extends Factory<User>',
      'model = User',
    ],
  },
  {
    name: 'factory --model',
    Command: MakeFactoryCommand,
    argv: ['make:factory', 'AuthorFactory', '--model=User'],
    file: 'database/factories/AuthorFactory.ts',
    contains: [`import { User } from '../../app/Models/User'`, 'extends Factory<User>'],
  },
  {
    name: 'rule',
    Command: MakeRuleCommand,
    argv: ['make:rule', 'Uppercase'],
    file: 'app/Rules/Uppercase.ts',
    contains: ['implements ValidationRule'],
  },
  {
    name: 'cast (Database calls get/set with model, key, value, attributes)',
    Command: MakeCastCommand,
    argv: ['make:cast', 'Money'],
    file: 'app/Casts/Money.ts',
    contains: ['class Money implements CastsAttributes', 'get(_model: object, _key: string, value: unknown'],
  },
  {
    name: 'observer',
    Command: MakeObserverCommand,
    argv: ['make:observer', 'User'],
    file: 'app/Observers/UserObserver.ts',
    contains: ['class UserObserver'],
  },
]

describe.each(cases)('$name', ({ Command: GeneratorUnderTest, argv, file, contains }) => {
  test('creates the file with the expected class and imports', async () => {
    const kernel = new Kernel(app, { output: new BufferedConsoleOutput(), input: new QueuedConsoleInput() })
    kernel.register(GeneratorUnderTest)
    expect(await kernel.handle(argv)).toBe(0)
    const full = join(base, file)
    expect(existsSync(full)).toBe(true)
    const content = readFileSync(full, 'utf8')
    for (const snippet of contains) expect(content).toContain(snippet)
  })

  test('refuses to overwrite without --force; --force overwrites', async () => {
    const first = new Kernel(app, { output: new BufferedConsoleOutput(), input: new QueuedConsoleInput() })
    first.register(GeneratorUnderTest)
    await first.handle(argv)

    const secondOutput = new BufferedConsoleOutput()
    const second = new Kernel(app, { output: secondOutput, input: new QueuedConsoleInput() })
    second.register(GeneratorUnderTest)
    expect(await second.handle(argv)).toBe(1)
    expect(secondOutput.stderr).toMatch(/^[A-Z][a-z]+ already exists\.\n$/)

    const third = new Kernel(app, { output: new BufferedConsoleOutput(), input: new QueuedConsoleInput() })
    third.register(GeneratorUnderTest)
    expect(await third.handle([...argv, '--force'])).toBe(0)
  })
})

describe('make:command', () => {
  test('without --command, the generated signature is app: plus the kebab-cased name', async () => {
    const kernel = new Kernel(app, { output: new BufferedConsoleOutput(), input: new QueuedConsoleInput() })
    kernel.register(MakeCommandCommand)
    expect(await kernel.handle(['make:command', 'SendEmails'])).toBe(0)
    const content = readFileSync(join(base, 'app/Console/Commands/SendEmails.ts'), 'utf8')
    expect(content).toContain(`signature = 'app:send-emails'`)
  })

  test("the class is named as given, with no Command suffix added or removed (Laravel's make:command)", async () => {
    const kernel = new Kernel(app, { output: new BufferedConsoleOutput(), input: new QueuedConsoleInput() })
    kernel.register(MakeCommandCommand)
    expect(await kernel.handle(['make:command', 'Admin/PruneUsers'])).toBe(0)
    expect(await kernel.handle(['make:command', 'ImportFeedCommand'])).toBe(0)
    expect(readFileSync(join(base, 'app/Console/Commands/Admin/PruneUsers.ts'), 'utf8')).toContain(`class PruneUsers extends Command`)
    const suffixed = readFileSync(join(base, 'app/Console/Commands/ImportFeedCommand.ts'), 'utf8')
    expect(suffixed).toContain('class ImportFeedCommand extends Command')
    expect(suffixed).toContain(`signature = 'app:import-feed-command'`)
    expect(existsSync(join(base, 'app/Console/Commands/PruneUsersCommand.ts'))).toBe(false)
  })
})

describe('make:observer', () => {
  test('has no --model option', async () => {
    const output = new BufferedConsoleOutput()
    const kernel = new Kernel(app, { output, input: new QueuedConsoleInput() })
    kernel.register(MakeObserverCommand)
    expect(await kernel.handle(['make:observer', 'Post', '--model=Post'])).toBe(1)
    expect(output.stderr).toContain('The "--model" option does not exist.')
  })
})

describe('generator messages', () => {
  test('use the singular kind of file, like Laravel', async () => {
    const output = new BufferedConsoleOutput()
    const kernel = new Kernel(app, { output, input: new QueuedConsoleInput() })
    kernel.register(MakePolicyCommand, MakeFactoryCommand)
    await kernel.handle(['make:policy', 'Post'])
    await kernel.handle(['make:factory', 'Post'])
    expect(output.stdout).toBe(
      `Policy [${join(base, 'app/Policies/PostPolicy.ts')}] created successfully.\n` +
        `Factory [${join(base, 'database/factories/PostFactory.ts')}] created successfully.\n`,
    )
  })
})

describe('make:provider', () => {
  const providers = () => readFileSync(join(base, 'bootstrap/providers.ts'), 'utf8')
  function withProviders(source: string) {
    mkdirSync(join(base, 'bootstrap'), { recursive: true })
    writeFileSync(join(base, 'bootstrap/providers.ts'), source)
  }
  async function make(...argv: string[]) {
    const output = new BufferedConsoleOutput()
    const kernel = new Kernel(app, { output, input: new QueuedConsoleInput() })
    kernel.register(MakeProviderCommand)
    const code = await kernel.handle(['make:provider', ...argv])
    return { code, output }
  }
  const SKELETON = "import { AppServiceProvider } from '../app/Providers/AppServiceProvider'\n\nexport default [AppServiceProvider]\n"

  test('make:provider Riak writes the class and adds it to bootstrap/providers.ts', async () => {
    withProviders(SKELETON)
    expect((await make('Riak')).code).toBe(0)
    expect(existsSync(join(base, 'app/Providers/RiakServiceProvider.ts'))).toBe(true)
    expect(providers()).toBe(
      "import { AppServiceProvider } from '../app/Providers/AppServiceProvider'\n" +
        "import { RiakServiceProvider } from '../app/Providers/RiakServiceProvider'\n\n" +
        'export default [AppServiceProvider, RiakServiceProvider]\n',
    )
  })

  test('a one-line list ending in a comma gets no hole', async () => {
    withProviders("import { AppServiceProvider } from '../app/Providers/AppServiceProvider'\n\nexport default [AppServiceProvider,]\n")
    await make('Riak')
    expect(providers()).toContain('export default [AppServiceProvider, RiakServiceProvider]\n')
  })

  test('a nested name imports from its folder', async () => {
    withProviders(SKELETON)
    await make('Billing/Stripe')
    expect(providers()).toContain("import { StripeServiceProvider } from '../app/Providers/Billing/StripeServiceProvider'\n")
    expect(providers()).toContain('export default [AppServiceProvider, StripeServiceProvider]')
  })

  test("--force over an existing provider doesn't list it twice", async () => {
    withProviders(SKELETON)
    await make('Riak')
    await make('Riak', '--force')
    expect(providers().match(/RiakServiceProvider/g)).toHaveLength(3)
  })

  test('a list over several lines keeps its layout', async () => {
    withProviders(
      "import { AppServiceProvider } from '../app/Providers/AppServiceProvider'\nimport { AuthServiceProvider } from '../app/Providers/AuthServiceProvider'\n\nexport default [\n  AppServiceProvider,\n  AuthServiceProvider\n]\n",
    )
    await make('Riak')
    expect(providers()).toBe(
      "import { AppServiceProvider } from '../app/Providers/AppServiceProvider'\nimport { AuthServiceProvider } from '../app/Providers/AuthServiceProvider'\n" +
        "import { RiakServiceProvider } from '../app/Providers/RiakServiceProvider'\n\n" +
        'export default [\n  AppServiceProvider,\n  AuthServiceProvider,\n  RiakServiceProvider,\n]\n',
    )
  })

  test("without bootstrap/providers.ts, or with a shape it can't edit, it writes the class and warns with the line to add", async () => {
    const missing = await make('Riak')
    expect(missing.code).toBe(0)
    expect(existsSync(join(base, 'app/Providers/RiakServiceProvider.ts'))).toBe(true)
    const warning =
      "Unable to automatically add the provider to bootstrap/providers.ts. Import RiakServiceProvider from '../app/Providers/RiakServiceProvider' there and add it to the list.\n"
    expect(missing.output.stderr).toBe(warning)
    withProviders('export default loadProviders()\n')
    const odd = await make('Riak', '--force')
    expect([odd.code, odd.output.stderr]).toEqual([0, warning])
    expect(providers()).toBe('export default loadProviders()\n')
  })
})

describe('make:policy', () => {
  async function make(...argv: string[]) {
    const kernel = new Kernel(app, { output: new BufferedConsoleOutput(), input: new QueuedConsoleInput() })
    kernel.register(MakePolicyCommand)
    expect(await kernel.handle(['make:policy', ...argv])).toBe(0)
  }

  test('make:policy Post writes a class with no methods', async () => {
    await make('Post')
    const content = readFileSync(join(base, 'app/Policies/PostPolicy.ts'), 'utf8')
    expect(content).toBe('export class PostPolicy {\n  //\n}\n')
    expect(content).not.toContain('return true')
  })

  test('a discovered policy with no methods allows nothing', async () => {
    class Post {}
    class PostPolicy {}
    const gate = new AccessGate(async () => ({ getAuthIdentifier: () => 1 }) as never).policy(Post, PostPolicy)
    expect(await gate.allows('update', new Post())).toBe(false)
    expect(await gate.allows('view', new Post())).toBe(false)
  })

  test('with --model every method returns false', async () => {
    await make('Post', '--model=Post')
    const content = readFileSync(join(base, 'app/Policies/PostPolicy.ts'), 'utf8')
    expect(content.match(/return false/g)?.length).toBe(7)
    expect(content).not.toContain('return true')
  })
})
