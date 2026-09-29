import { join } from 'node:path'
import {
  ClassRegistry, ConfigRepository, ConsoleKernel, DatabaseManager, EventDispatcher, HttpRequest, RouteModelResolver,
  type ClosureCommand, type CommandContext,
} from '@orieljs/contracts'
import { Application } from '@orieljs/foundation'
import {
  AbstractPaginator, DatabaseManagerImpl, DatabaseServiceProvider, DB, Model, ModelRegistry, RouteModelResolverImpl, Schema,
  SchemaBuilder, SchemaBuilderToken,
} from '@orieljs/database'
import { afterEach, describe, expect, test } from 'vitest'
import { User } from './fixtures/app/app/Models/User'
import { FakeEvents } from './support/FakeEvents'

const base = join(import.meta.dirname, 'fixtures/app')

type Handler = (this: CommandContext) => unknown
class FakeKernel {
  readonly handlers = new Map<string, Handler>()
  command(signature: string, handler: Handler): ClosureCommand {
    this.handlers.set(signature.split(' ')[0]!, handler)
    const command = { signature, description: '', handle: () => undefined, purpose: () => command }
    return command as unknown as ClosureCommand
  }
}

/** A model that registers a listener in static booted(), as the docs recommend. */
class Ticket extends Model {
  protected override table = 'tickets'
  protected override fillable = ['title']

  static override booted(): void {
    this.creating((ticket) => {
      ticket.setAttribute('code', `T-${String(ticket.getAttribute('title'))}`)
    })
  }
}

let app: Application | undefined
afterEach(async () => {
  AbstractPaginator.resetResolvers()
  await (app?.make(DatabaseManager) as DatabaseManagerImpl | undefined)?.disconnectAll()
  app = undefined
})

async function boot(configure: (app: Application) => void = () => undefined): Promise<Application> {
  const created = await Application.configure({ basePath: base }).withProviders([DatabaseServiceProvider]).create()
  configure(created)
  await created.boot()
  return (app = created)
}

describe('DatabaseServiceProvider', () => {
  test('binds the DatabaseManager as a singleton and merges Laravel\'s config defaults', async () => {
    const application = await boot()
    const manager = application.make(DatabaseManager)
    expect(manager).toBeInstanceOf(DatabaseManagerImpl)
    expect(application.make(DatabaseManager)).toBe(manager)
    expect(manager.connection().getName()).toBe('sqlite')
    const config = application.make(ConfigRepository)
    expect(config.get('database.default')).toBe('sqlite')
    expect(config.get('database.migrations')).toEqual({ table: 'migrations', update_date_on_publish: true })
    const redis = { url: process.env.REDIS_URL || undefined, host: '127.0.0.1', port: 6379, password: undefined }
    expect(config.get('database.redis')).toEqual({ client: 'ioredis', default: { ...redis, db: 0 }, cache: { ...redis, db: 1 } })
    expect(application.make(SchemaBuilderToken)).toBeInstanceOf(SchemaBuilder)
    expect(application.make(RouteModelResolver)).toBeInstanceOf(RouteModelResolverImpl)
  })

  test('the DB and Schema facades work against the app', async () => {
    await boot()
    await Schema.create('provider_items', (table) => {
      table.id()
      table.string('name')
    })
    await DB.table('provider_items').insert({ name: 'one' })
    expect(await DB.table('provider_items').value('name')).toBe('one')
  })

  test('boot discovers app/Models (and registers them in the ClassRegistry) and database/factories', async () => {
    const application = await boot()
    expect(application.make(ModelRegistry).all().map((entry) => entry.name).sort()).toEqual(['Post', 'Role', 'User'])
    expect(application.make(ClassRegistry).resolve('User')).toBe(User)
    expect(User.factory()).toBeDefined()
    const resolver = application.make(RouteModelResolver)
    await application.make(DatabaseManager).statement('create table app_users (id integer primary key autoincrement, name varchar, email varchar, is_admin integer default 0, created_at datetime, updated_at datetime)')
    const user = await User.factory().create({ name: 'Bound' })
    expect(((await resolver.resolve('user', String(user.id))) as User).name).toBe('Bound')
  })

  test('registers the migrate*, db:seed and model:types commands when a ConsoleKernel is bound', async () => {
    const kernel = new FakeKernel()
    await boot((application) => application.instance(ConsoleKernel, kernel as unknown as ConsoleKernel))
    expect([...kernel.handlers.keys()]).toEqual([
      'migrate', 'migrate:install', 'migrate:rollback', 'migrate:reset', 'migrate:refresh', 'migrate:fresh', 'migrate:status', 'db:seed',
      'make:migration', 'model:types',
    ])
    const output: string[] = []
    const command = { option: () => undefined, argument: () => undefined, line: (text: string) => output.push(text), info: (text: string) => output.push(text) }
    expect(await kernel.handlers.get('migrate')!.call(command as unknown as CommandContext)).toBe(0)
    expect(output).toContain('  2026_01_01_000000_create_mig_users_table DONE')
    expect(await DB.table('mig_users').count()).toBe(0)
  })

  test('listeners registered in static booted() work in every new application (one per test)', async () => {
    for (const title of ['first', 'second']) {
      const events = new FakeEvents()
      await boot((application) => application.instance(EventDispatcher, events))
      await DB.statement('create table tickets (id integer primary key autoincrement, title varchar, code varchar, created_at datetime, updated_at datetime)')
      const ticket = await Ticket.create({ title })
      expect(ticket.getAttribute('code')).toBe(`T-${title}`)
      expect(events.hasListeners('eloquent.creating: Ticket')).toBe(true)
      await (app!.make(DatabaseManager) as DatabaseManagerImpl).disconnectAll()
    }
  })

  test('pagination reads the page, path and query string from the current request scope', async () => {
    const application = await boot()
    await DB.statement('create table app_users (id integer primary key autoincrement, name varchar, email varchar, is_admin integer default 0, created_at datetime, updated_at datetime)')
    await User.factory(3).create()
    const request = {
      url: () => 'http://localhost/users',
      input: (key: string) => (key === 'page' ? '2' : undefined),
      query: () => ({ page: '2', sort: 'name' }),
    }
    const scope = application.createScope()
    scope.instance(HttpRequest, request as unknown as HttpRequest)
    const page = await scope.run(async () => (await User.orderBy('id').paginate(2)).withQueryString())
    expect(page.currentPage()).toBe(2)
    expect(page.path()).toBe('http://localhost/users')
    expect(page.previousPageUrl()).toBe('http://localhost/users?page=1&sort=name')
    const outside = await User.orderBy('id').paginate(2)
    expect([outside.currentPage(), outside.path()]).toEqual([1, '/'])
  })
})
