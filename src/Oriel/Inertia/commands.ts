import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { ConfigRepository, Router, type Application, type CommandContext, type ConsoleKernel } from '@orieljs/contracts'
import { renderRoutesModule, renderServerRouteTypes, routeTable } from './routes'
import type { HttpGateway } from './ssr/HttpGateway'

/** app/Http/Middleware/HandleInertiaRequests.ts, written by inertia:middleware. */
export const MIDDLEWARE_STUB = `import { InertiaMiddleware } from '@orieljs/framework'
import type { HttpRequest } from '@orieljs/framework/contracts'

export class {{ class }} extends InertiaMiddleware {
  /** The root view loaded on the first page visit: resources/views/app.tsx. */
  protected override rootViewName = 'app'

  /** Props shared with every page (typed for the pages by \`oriel inertia:types\`). */
  override async share(request: HttpRequest) {
    return {
      ...(await super.share(request)),
    }
  }
}
`

/** Route names left out of the browser's route table unless config/inertia sets types.except_routes. */
export const DEFAULT_EXCEPT_ROUTES = ['live.*', 'vercel.*']

/** The page-type generator lives in @orieljs/vite (it needs the TypeScript compiler, a dev dependency). */
export interface PageTypesModule {
  generatePageTypes(options: { root: string; output: string; tsconfig?: string }): Promise<{ output: string; pages: number; warnings: string[] }>
}

/** Loaded at run time so the framework doesn't depend on @orieljs/vite; the specifier is a variable on purpose. */
async function loadPageTypes(): Promise<PageTypesModule | undefined> {
  const specifier = '@orieljs/vite/types'
  try {
    return (await import(/* @vite-ignore */ specifier)) as PageTypesModule
  } catch {
    return undefined
  }
}

export interface InertiaCommandOptions {
  /** Replaces the dynamic import of @orieljs/vite/types (tests). */
  pageTypes?: () => Promise<PageTypesModule | undefined>
  /** Replaces child_process.spawn for inertia:start-ssr (tests). */
  spawn?: typeof spawn
}

/** route:types, inertia:types, inertia:middleware, inertia:start-ssr, inertia:stop-ssr and inertia:check-ssr. */
export function registerInertiaCommands(kernel: ConsoleKernel, app: Application, gateway: HttpGateway, options: InertiaCommandOptions = {}): void {
  const config = <T>(key: string, fallback: T): T => (app.bound(ConfigRepository) ? app.make(ConfigRepository).get<T>(key, fallback) : fallback)
  const absolute = (path: string) => (isAbsolute(path) ? path : app.basePath(path))

  kernel
    .command(
      'route:types {--output= : Where to write the route module} {--server= : Where to write the server route name types}',
      async function (this: CommandContext) {
        if (!app.bound(Router)) {
          this.error('The router is not available. Is the Routing service provider registered?')
          return 1
        }
        const output = absolute(optionText(this.option('output')) ?? config('inertia.types.routes', 'resources/js/oriel/routes.ts'))
        const server = absolute(optionText(this.option('server')) ?? config('inertia.types.server_routes', 'types/routes.d.ts'))
        const table = routeTable(app.make(Router).getRoutes(), config<string[]>('inertia.types.except_routes', DEFAULT_EXCEPT_ROUTES))
        await mkdir(dirname(output), { recursive: true })
        await writeFile(output, renderRoutesModule(table))
        await mkdir(dirname(server), { recursive: true })
        await writeFile(server, renderServerRouteTypes(routeTable(app.make(Router).getRoutes())))
        this.info(`Route types for ${Object.keys(table).length} named routes written to ${relative(app.basePath(), output)}.`)
        return 0
      },
    )
    .purpose('Generate the route table and route name types for the frontend')

  kernel
    .command('inertia:types {--output= : Where to write the page types}', async function (this: CommandContext) {
      const module = await (options.pageTypes ?? loadPageTypes)()
      if (module === undefined) {
        this.error('Generating page types needs @orieljs/vite: install it as a dev dependency.')
        return 1
      }
      const output = absolute(optionText(this.option('output')) ?? config('inertia.types.pages', 'resources/js/oriel/pages.d.ts'))
      const result = await module.generatePageTypes({ root: app.basePath(), output })
      for (const warning of result.warnings) this.warn(warning)
      this.info(`Page types for ${result.pages} pages written to ${relative(app.basePath(), result.output)}.`)
      return 0
    })
    .purpose('Generate TypeScript types for the Inertia page props')

  kernel
    .command('inertia:middleware {name=HandleInertiaRequests : The middleware class name} {--force : Overwrite an existing file}', async function (this: CommandContext) {
      const name = String(this.argument('name') ?? 'HandleInertiaRequests')
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
        this.error(`Middleware name [${name}] is not a valid class name.`)
        return 1
      }
      const file = app.appPath(join('Http', 'Middleware', `${name}.ts`))
      if (existsSync(file) && this.option('force') !== true) {
        this.error(`Middleware [${relative(app.basePath(), file)}] already exists.`)
        return 1
      }
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, MIDDLEWARE_STUB.replace('{{ class }}', () => name))
      this.info(`Middleware [${relative(app.basePath(), file)}] created successfully.`)
      return 0
    })
    .purpose('Create a new Inertia middleware')

  kernel
    .command('inertia:start-ssr {--runtime= : The runtime that runs the SSR bundle (node or bun)}', async function (this: CommandContext) {
      if (!config('inertia.ssr.enabled', true)) {
        this.error('Inertia SSR is not enabled. Enable it via the `inertia.ssr.enabled` config option.')
        return 1
      }
      const bundle = gateway.bundle()
      if (bundle === undefined) {
        this.error('Inertia SSR bundle not found. Build it with `vite build --ssr`, or set `inertia.ssr.bundle`.')
        return 1
      }
      const port = urlPort(gateway.productionUrl())
      if (port === undefined) {
        this.error(`inertia.ssr.url [${gateway.productionUrl()}] is not a URL.`)
        return 1
      }
      const runtime = optionText(this.option('runtime')) ?? config('inertia.ssr.runtime', 'node')
      // The bundle's server listens on INERTIA_SSR_PORT (the SSR entry @orieljs/vite generates reads it).
      const child = (options.spawn ?? spawn)(runtime, [bundle], { stdio: 'inherit', env: { ...process.env, INERTIA_SSR_PORT: port } })
      return await new Promise<number>((resolve) => {
        // Killed by a signal (the OOM killer's SIGKILL), the server failed: a restart-on-failure supervisor must see it.
        child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)))
        child.on('error', (error) => {
          this.error(`Could not start the SSR server: ${error.message}`)
          resolve(1)
        })
      })
    })
    .purpose('Start the Inertia SSR server')

  kernel
    .command('inertia:stop-ssr', async function (this: CommandContext) {
      // A server that isn't there can't be stopped (Laravel's "Unable to connect"). Asked first through its health
      // check, since the failed shutdown request can't tell: Bun retries it on a new connection and is refused.
      if (!(await gateway.isHealthy())) {
        this.error('Unable to connect to Inertia SSR server.')
        return 1
      }
      try {
        await fetch(`${gateway.productionUrl()}/shutdown`)
      } catch {
        // The server exits before it answers: a failed request is the expected outcome.
      }
      this.info('Inertia SSR server stopped.')
      return 0
    })
    .purpose('Stop the Inertia SSR server')

  kernel
    .command('inertia:check-ssr', async function (this: CommandContext) {
      if (await gateway.isHealthy()) {
        this.info('Inertia SSR server is running.')
        return 0
      }
      this.error('Inertia SSR server is not running.')
      return 1
    })
    .purpose('Check the Inertia SSR server health status')
}

/** The port a URL points at (its scheme's default when it has none), or undefined when it isn't an http(s) URL. */
function urlPort(url: string): string | undefined {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined
    return parsed.port !== '' ? parsed.port : parsed.protocol === 'https:' ? '443' : '80'
  } catch {
    return undefined
  }
}

/** An option value as text, or undefined when absent/empty/false. */
function optionText(value: unknown): string | undefined {
  return value === undefined || value === null || value === false || value === '' ? undefined : String(value)
}
