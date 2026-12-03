import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import {
  ConfigRepository,
  Router,
  type Application,
  type CommandContext,
  type ConsoleKernel,
  type MiddlewareReference,
  type Route,
} from '@orieljs/contracts'
import { ExportError, exportSite } from './export/export'
import { CORS_CONFIG_STUB } from './middleware/HandleCors'
import { defaultHostname, serve } from './server/serve'
import type { RunningServer, ServeOptions } from './server/types'
import { envArgument, serverEnvironment } from './watch/environment'
import { watchFiles } from './watch/files'
import { claimPort, listenFailure } from './watch/port'
import { WatchedServer, type WatchedServerOptions } from './watch/WatchedServer'

interface Io {
  option(name: string): string | undefined
  flag(name: string): boolean
  info(message: string): void
  line(message: string): void
  warn(message: string): void
  error(message: string): void
}

/**
 * The closure command's `this` (the contract's CommandContext), with the options normalised: a value option that
 * is absent (undefined, null, false or '') reads as undefined, and a flag is true only when set.
 */
function io(command: CommandContext): Io {
  return {
    option: (name) => {
      const value: unknown = command.option(name)
      return value === undefined || value === null || value === false || value === '' ? undefined : String(value)
    },
    flag: (name) => {
      const value: unknown = command.option(name)
      return value === true || value === 'true' || value === '1'
    },
    info: (message) => command.info(message),
    line: (message) => command.line(message),
    warn: (message) => command.warn(message),
    error: (message) => command.error(message),
  }
}

export interface RouteListRow {
  /** 'GET|HEAD' */
  readonly method: string
  readonly uri: string
  readonly name: string | null
  /** 'PostController@show' or 'Closure' */
  readonly action: string
  readonly middleware: string[]
}

interface ListableRoute extends Route {
  getActionName?(): string
  gatherMiddleware?(): MiddlewareReference[]
}

const middlewareName = (reference: MiddlewareReference): string => (typeof reference === 'string' ? reference : reference.name)

/** One row per route, sorted by URI (Laravel's default --sort=uri; ties keep registration order). */
export function routeListRows(routes: readonly Route[]): RouteListRow[] {
  const rows = routes.map((route) => {
    const listable = route as ListableRoute
    return {
      method: route.methods.join('|'),
      uri: route.uri,
      name: route.getName() ?? null,
      action: typeof listable.getActionName === 'function' ? listable.getActionName() : 'Closure',
      middleware: typeof listable.gatherMiddleware === 'function' ? listable.gatherMiddleware().map(middlewareName) : [],
    }
  })
  return rows.sort((a, b) => (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0))
}

export interface RouteListFilters {
  method?: string
  name?: string
  path?: string
  /** Comma-separated. */
  exceptPath?: string
}

/** Laravel's RouteListCommand::filterRoute: substring matches, method compared uppercased. */
export function filterRouteList(rows: readonly RouteListRow[], filters: RouteListFilters): RouteListRow[] {
  const excluded = (filters.exceptPath ?? '').split(',').filter((path) => path !== '')
  return rows.filter((row) => {
    if (filters.name !== undefined && !(row.name ?? '').includes(filters.name)) return false
    if (filters.path !== undefined && !row.uri.includes(filters.path)) return false
    if (filters.method !== undefined && !row.method.includes(filters.method.toUpperCase())) return false
    return !excluded.some((path) => row.uri.includes(path))
  })
}

/**
 * Laravel's route:list layout: the method column padded, the URI, a dotted leader, then `name › action`
 * (closures show only the name), and a right-aligned "Showing [n] routes" footer.
 */
export function formatRouteList(rows: readonly RouteListRow[], width: number): string[] {
  const methodWidth = Math.max(...rows.map((row) => row.method.length))
  const lines = rows.map((row) => {
    const spaces = ' '.repeat(Math.max(methodWidth + 6 - row.method.length, 0))
    const action = row.action === 'Closure' ? (row.name ?? '') : row.name === null ? row.action : `${row.name} › ${row.action}`
    const used = row.method.length + spaces.length + row.uri.length + action.length + 6 + (action === '' ? 0 : 1)
    const dots = '.'.repeat(Math.max(width - used, 0))
    return `  ${row.method} ${spaces}${row.uri}${dots === '' ? '' : ` ${dots}`}${action === '' ? '' : ` ${action}`}`
  })
  const count = `Showing [${rows.length}] ${rows.length === 1 ? 'route' : 'routes'}`
  return [...lines, '', `${' '.repeat(Math.max(width - count.length - 2, 0))}${count}`]
}

/** The routes/api.ts that install:api writes (Laravel's api.stub, with the token guard). */
export const API_ROUTES_STUB = `import { request, Route } from '@orieljs/framework'

Route.get('/user', () => request().user()).middleware('auth:token')
`

/**
 * Adds `api: 'routes/api.ts'` to withRouting() in bootstrap/app.ts: uncomments a commented `// api:` entry,
 * else inserts it after the `web:` entry, else at the start of withRouting({, else adds a withRouting() call
 * before create(). Returns the source unchanged when api is already there, and undefined when it can't tell where.
 * (Function replacers, so a `$` in the file is never read as a replacement pattern.)
 */
export function addApiRouting(source: string): string | undefined {
  const code = source.replace(/^[ \t]*\/\/.*$/gm, '')
  if (/withRouting\(\s*\{[^}]*\bapi\s*:/.test(code)) return source
  const commented = /^([ \t]*)\/\/\s*(api:\s*['"`][^'"`\n]*['"`],?)[ \t]*$/m.exec(source)
  if (commented !== null) return source.replace(commented[0], () => `${commented[1]}${commented[2]}`)
  const web = /^([ \t]*)web:\s*(['"`])[^'"`\n]*\2[ \t]*,?[ \t]*$/m.exec(source)
  if (web !== null) {
    const line = web[0].trimEnd()
    return source.replace(web[0], () => `${line.endsWith(',') ? line : `${line},`}\n${web[1]}api: 'routes/api.ts',`)
  }
  const inline = /withRouting\(\s*\{/.exec(source)
  if (inline !== null) return source.replace(inline[0], () => `${inline[0]} api: 'routes/api.ts',`)
  const create = /^([ \t]*)\.create\(\)/m.exec(source)
  if (create !== null) return source.replace(create[0], () => `${create[1]}.withRouting({ api: 'routes/api.ts' })\n${create[0]}`)
  return undefined
}

export interface HttpCommandOptions {
  /** Replaces serve() (tests). */
  serve?: (app: Application, options: ServeOptions) => Promise<RunningServer>
  /** The terminal width for route:list. Default: process.stdout.columns, else 120. */
  terminalWidth?: () => number
  /** Replaces `serve --watch`'s restarting server (tests). Resolves the command's exit code. */
  watch?: (options: WatchedServerOptions) => Promise<number>
}

/**
 * `serve --watch`: claims the port once (`--port`, else PORT, SERVER_PORT, 8000; 0 picks a free one), so every
 * restart serves on the same port and a taken port fails at once, then runs `serve` on it in a child process that
 * restarts when the app's files change. The child is this runtime with its flags and script (`node oriel`,
 * `bun oriel`), in this folder, with the environment this process started with, so an edited .env applies; a `--env`
 * given to this command is passed on, with `APP_ENV`.
 */
async function serveWatching(app: Application, out: Io, port: string | undefined, run: (options: WatchedServerOptions) => Promise<number>): Promise<number> {
  const hostname = out.option('host') ?? defaultHostname()
  const requested = port !== undefined ? Number(port) : Number(process.env.PORT ?? process.env.SERVER_PORT ?? 8000)
  let claimed: number
  try {
    claimed = await claimPort(hostname, requested)
  } catch (error) {
    out.error(listenFailure(hostname, requested, error))
    return 1
  }
  const script = process.argv[1]
  if (script === undefined) {
    out.error("serve --watch can't tell which script started this process, so it can't start the server.")
    return 1
  }
  const environment = envArgument(process.argv.slice(2))
  return run({
    command: [
      process.execPath,
      ...process.execArgv,
      script,
      'serve',
      ...(environment !== undefined ? [`--env=${environment}`] : []),
      `--host=${hostname}`,
      `--port=${claimed}`,
    ],
    cwd: process.cwd(),
    env: environment !== undefined ? { ...serverEnvironment(), APP_ENV: environment } : serverEnvironment(),
    watch: (onChange) =>
      watchFiles(app.basePath(), onChange, { onError: (folder, error) => out.warn(`Unable to watch [${folder}] for changes: ${error.message}`) }),
    info: (message) => out.info(message),
    error: (message) => out.error(message),
  })
}

/** `export`: the app's pages as files, set by config/export.ts (Laravel: spatie/laravel-export's export command). */
async function exportCommand(app: Application, out: Io): Promise<number> {
  const config = <T>(key: string, fallback: T): T => (app.bound(ConfigRepository) ? app.make(ConfigRepository).get<T>(key, fallback) : fallback)
  const fileNames = config<string>('export.file_names', 'html')
  if (fileNames !== 'html' && fileNames !== 'directory') {
    out.error(`export.file_names is "html" or "directory", not "${fileNames}".`)
    return 1
  }
  const output = out.option('output') ?? config<string>('export.output', 'dist')
  const baseUrl = config<string>('app.url', 'http://localhost')
  const started = performance.now()
  try {
    const result = await exportSite(app, {
      output: resolve(app.basePath(), output),
      baseUrl,
      crawl: config<boolean>('export.crawl', true),
      paths: config<string[]>('export.paths', []),
      exclude: config<string[]>('export.exclude', []),
      fileNames,
      publicPath: app.publicPath(),
    })
    const origin = new URL(baseUrl).origin
    for (const { path, location } of result.redirects) {
      out.line(`Redirect ${path} → ${location.startsWith(origin) ? location.slice(origin.length) || '/' : location}, not written.`)
    }
    const pages = result.pages.length === 1 ? '1 page' : `${result.pages.length} pages`
    out.info(`Exported ${pages} to [${output}] in ${Math.round(performance.now() - started)} ms.`)
    return 0
  } catch (error) {
    out.error(error instanceof ExportError ? error.message : error instanceof Error ? error.message : String(error))
    return 1
  }
}

/** Registers `serve`, `route:list`, `export` and `install:api` as closure commands (PC1). */
export function registerHttpCommands(kernel: ConsoleKernel, app: Application, options: HttpCommandOptions = {}): void {
  const serveApp = options.serve ?? serve
  const terminalWidth = options.terminalWidth ?? (() => process.stdout.columns ?? 120)
  const runWatching = options.watch ?? ((watchOptions: WatchedServerOptions) => new WatchedServer(watchOptions).run())

  kernel
    .command(
      'serve {--host= : The host address to serve the application on} {--port= : The port to serve the application on} ' +
        '{--workers= : The number of processes to serve with, or auto for one per core} ' +
        '{--watch : Automatically restart the server when the application is modified}',
      async function (this: CommandContext) {
        const out = io(this)
        const port = out.option('port')
        if (port !== undefined && !/^\d+$/.test(port)) {
          out.error('The --port option must be a number.')
          return 1
        }
        const workers = out.option('workers')
        if (workers !== undefined && !/^(\d+|auto)$/.test(workers)) {
          out.error('The --workers option must be a number or auto.')
          return 1
        }
        if (out.flag('watch')) {
          if (workers !== undefined) {
            out.error('serve --watch runs one process: leave --workers out.')
            return 1
          }
          return serveWatching(app, out, port, runWatching)
        }
        const host = out.option('host')
        const server = await serveApp(app, {
          ...(host !== undefined && host !== '' && { hostname: host }),
          ...(port !== undefined && { port: Number(port) }),
          ...(workers !== undefined && { workers: workers === 'auto' ? ('auto' as const) : Number(workers) }),
          onListen: (running) => {
            out.info(`Server running on [${running.url}]${running.workers > 1 ? ` with ${running.workers} workers` : ''}.`)
            out.line('Press Ctrl+C to stop the server')
          },
        })
        await server.closed
        return 0
      },
    )
    .purpose('Serve the application on the Oriel development server')

  kernel
    .command(
      'route:list {--method= : Filter the routes by method} {--name= : Filter the routes by name} ' +
        '{--path= : Only show routes matching the given path pattern} ' +
        '{--except-path= : Do not display the routes matching the given path pattern} ' +
        '{--reverse : Reverse the ordering of the routes} {--json : Output the route list as JSON}',
      function (this: CommandContext) {
        const out = io(this)
        if (!app.bound(Router)) {
          out.error('The router is not available. Is the Routing service provider registered?')
          return 1
        }
        const all = routeListRows(app.make(Router).getRoutes())
        if (all.length === 0) {
          out.error("Your application doesn't have any routes.")
          return 0
        }
        const rows = filterRouteList(all, {
          ...(out.option('method') !== undefined && { method: out.option('method') }),
          ...(out.option('name') !== undefined && { name: out.option('name') }),
          ...(out.option('path') !== undefined && { path: out.option('path') }),
          ...(out.option('except-path') !== undefined && { exceptPath: out.option('except-path') }),
        })
        if (rows.length === 0) {
          out.error("Your application doesn't have any routes matching the given criteria.")
          return 0
        }
        if (out.flag('reverse')) rows.reverse()
        if (out.flag('json')) {
          out.line(JSON.stringify(rows))
          return 0
        }
        for (const line of formatRouteList(rows, terminalWidth())) out.line(line)
        return 0
      },
    )
    .purpose('List all registered routes')

  kernel
    .command('export {--output= : The folder to write the site to (default: config export.output, else dist)}', function (this: CommandContext) {
      return exportCommand(app, io(this))
    })
    .purpose("Export the application's pages as static files")

  kernel
    .command('install:api {--force : Overwrite any existing API routes file}', async function (this: CommandContext) {
      const out = io(this)
      const routesFile = app.basePath('routes/api.ts')
      if (existsSync(routesFile) && !out.flag('force')) {
        out.error('API routes file already exists.')
      } else {
        await mkdir(dirname(routesFile), { recursive: true })
        await writeFile(routesFile, API_ROUTES_STUB)
        out.info('Published API routes file.')
      }

      const corsFile = app.configPath('cors.ts')
      if (!existsSync(corsFile)) {
        await mkdir(dirname(corsFile), { recursive: true })
        await writeFile(corsFile, CORS_CONFIG_STUB)
        out.info('Published CORS config file.')
      }

      const bootstrapFile = app.bootstrapPath('app.ts')
      const source = existsSync(bootstrapFile) ? await readFile(bootstrapFile, 'utf8') : undefined
      const updated = source === undefined ? undefined : addApiRouting(source)
      if (updated === undefined) {
        out.warn(
          'Unable to automatically add API route definition to bootstrap file. ' +
            "Add api: 'routes/api.ts' to withRouting() in bootstrap/app.ts.",
        )
      } else if (updated !== source) {
        await writeFile(bootstrapFile, updated)
      }

      out.info('API scaffolding installed.')
      return 0
    })
    .purpose('Create an API routes file and prepare the application for API authentication')
}
