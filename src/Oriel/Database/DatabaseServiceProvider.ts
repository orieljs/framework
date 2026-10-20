import {
  Application,
  ClassRegistry,
  ConfigRepository,
  ConsoleKernel,
  DatabaseManager,
  HttpRequest,
  PaginationState,
  RouteModelResolver,
} from '@orieljs/contracts'
import { BindingResolutionError, currentContainer } from '@orieljs/container'
import { ServiceProvider } from '@orieljs/support'
import { registerMigrationCommands, registerModelTypesCommand, type DatabaseCommandContext } from './Console/commands'
import { DatabaseManagerImpl, type DatabaseConfig } from './DatabaseManager'
import { discoverFactories } from './Eloquent/Factories/Factory'
import { Model } from './Eloquent/Model'
import { SchemaBuilderToken } from './facades'
import { ModelRegistry } from './ModelRegistry'
import { AbstractPaginator } from './Pagination/AbstractPaginator'
import { RouteModelResolverImpl } from './RouteModelResolver'

const env = (key: string, fallback?: string): string | undefined => {
  const value = process.env[key]
  return value === undefined || value === '' ? fallback : value
}

/** Laravel 11's config/database.php defaults (the app's config/database.ts wins, key by key). */
export function databaseConfigDefaults(app: Pick<Application, 'databasePath'>): DatabaseConfig & Record<string, unknown> {
  return {
    default: env('DB_CONNECTION', 'sqlite')!,
    connections: {
      sqlite: {
        driver: 'sqlite',
        url: env('DB_URL'),
        database: env('DB_DATABASE', app.databasePath('database.sqlite')),
        foreign_key_constraints: env('DB_FOREIGN_KEYS', 'true') !== 'false',
      },
      mysql: {
        driver: 'mysql',
        url: env('DB_URL'),
        host: env('DB_HOST', '127.0.0.1'),
        port: env('DB_PORT', '3306'),
        database: env('DB_DATABASE', 'laravel'),
        username: env('DB_USERNAME', 'root'),
        password: env('DB_PASSWORD', ''),
        charset: env('DB_CHARSET', 'utf8mb4'),
        collation: env('DB_COLLATION', 'utf8mb4_unicode_ci'),
      },
      pgsql: {
        driver: 'pgsql',
        url: env('DB_URL'),
        host: env('DB_HOST', '127.0.0.1'),
        port: env('DB_PORT', '5432'),
        database: env('DB_DATABASE', 'laravel'),
        username: env('DB_USERNAME', 'root'),
        password: env('DB_PASSWORD', ''),
        charset: env('DB_CHARSET', 'utf8'),
        search_path: 'public',
      },
    },
    migrations: { table: 'migrations', update_date_on_publish: true } as DatabaseConfig['migrations'],
    // Laravel keeps the Redis connections here; Cache, Queue and Session resolve database.redis.<connection>.
    redis: {
      client: 'ioredis',
      default: { url: env('REDIS_URL'), host: '127.0.0.1', port: 6379, password: undefined, db: 0 },
      cache: { url: env('REDIS_URL'), host: '127.0.0.1', port: 6379, password: undefined, db: 1 },
    },
  }
}

/** The current request, when the current container is a request scope with one. */
function currentRequest(): HttpRequest | undefined {
  const container = currentContainer()
  if (!container?.bound(HttpRequest)) return undefined
  try {
    return container.make(HttpRequest)
  } catch {
    return undefined // scoped binding resolved outside a request scope (R13)
  }
}

/**
 * The PaginationState of the current container, when it resolves (Live binds one for the application, which answers
 * while a WithPagination component mounts, runs an update's hooks and actions, or renders).
 */
function paginationState(): PaginationState | undefined {
  const container = currentContainer()
  if (!container?.bound(PaginationState)) return undefined
  try {
    return container.make(PaginationState)
  } catch (error) {
    if (error instanceof BindingResolutionError) return undefined // a scoped binding resolved outside a request scope
    throw error
  }
}

/**
 * Points the paginators at the current request: ?page=, ?cursor=, the URL and the query string (Laravel's resolvers).
 * A bound PaginationState is asked first for the page and the path (Livewire's WithPagination replaces Laravel's
 * resolvers the same way); what it leaves undefined comes from the request.
 */
export function usePaginationResolvers(): void {
  AbstractPaginator.currentPathResolver = () => paginationState()?.currentPath() ?? currentRequest()?.url() ?? '/'
  AbstractPaginator.currentPageResolver = (pageName) => {
    const state = paginationState()?.currentPage(pageName)
    if (state !== undefined) return state
    const page = Number(currentRequest()?.input(pageName))
    return Number.isInteger(page) && page >= 1 ? page : 1
  }
  AbstractPaginator.queryStringResolver = () => (currentRequest()?.query<Record<string, unknown>>() ?? {})
  AbstractPaginator.currentCursorResolver = (cursorName) => currentRequest()?.input(cursorName)
}

/**
 * Binds the database layer: the DatabaseManager (a root singleton owning the pools) behind the DB facade, the
 * Schema facade's SchemaBuilder, the ModelRegistry and the RouteModelResolver. At boot it discovers app/Models,
 * factories (console and tests), points pagination at the current request, and registers the migrate*, db:seed,
 * make:migration and model:types commands when a ConsoleKernel is bound. It also merges Laravel's database.redis
 * connections, which Cache, Queue and Session read.
 */
export class DatabaseServiceProvider extends ServiceProvider {
  override register(): void {
    // Models booted by an earlier application (tests make one per test) boot again, so the listeners that
    // static booted() registers reach this application's EventDispatcher.
    Model.clearBootedModels()
    this.mergeConfigFrom(databaseConfigDefaults(this.app), 'database')
    this.app.singleton(DatabaseManager, () => new DatabaseManagerImpl(() => this.app.make(ConfigRepository).get<DatabaseConfig>('database')))
    // At the end of the process: close every connection's pool (never builds a manager to do it).
    this.app.onShutdown(async () => {
      if (this.app.resolved(DatabaseManager)) await this.app.make(DatabaseManager).disconnectAll()
    })
    this.app.singleton(ModelRegistry)
    this.app.singleton(RouteModelResolver, () => new RouteModelResolverImpl(this.app.make(ModelRegistry)))
    this.app.bind(SchemaBuilderToken, () => this.manager().getSchemaBuilder())
  }

  override async boot(): Promise<void> {
    // post.author.name reads the relation method's name: warn about it while developing.
    Model.warnOnRelationPropertyAccess(!this.app.isProduction())
    usePaginationResolvers()
    const registry = this.app.make(ModelRegistry)
    const classes = this.app.bound(ClassRegistry) ? this.app.make(ClassRegistry) : undefined
    for (const entry of await registry.discover(this.app.appPath('Models'))) {
      // Queue and Live serialize models as class name + key.
      if (classes && !classes.has(entry.name)) classes.register(entry.model, entry.name)
    }
    if (this.app.runningInConsole() || this.app.runningUnitTests()) await discoverFactories(this.app.databasePath('factories'))
    if (this.app.bound(ConsoleKernel)) {
      const kernel = this.app.make(ConsoleKernel)
      const context: DatabaseCommandContext = { app: this.app, manager: () => this.manager(), models: async () => registry }
      registerMigrationCommands(kernel, context)
      registerModelTypesCommand(kernel, context)
    }
  }

  private manager(): DatabaseManagerImpl {
    return this.app.make(DatabaseManager) as DatabaseManagerImpl
  }
}
