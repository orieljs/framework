import { spawn } from 'node:child_process'
import { relative, resolve } from 'node:path'
import type { Plugin } from 'vite'
import { generatePageTypes } from './types/pageTypes'

export interface TypesOptions {
  /** Generate the page-prop types (default true), optionally at another path. */
  pages?: boolean | string
  /** Run `oriel route:types` (default true). */
  routes?: boolean
  /** The command that runs the Oriel CLI (default: node oriel, or bun oriel under Bun). */
  command?: string[]
}

/** Runs a command in `cwd`; resolves with its exit code (never rejects). */
export type CommandRunner = (command: string[], cwd: string) => Promise<number>

export const runCommand: CommandRunner = (command, cwd) =>
  new Promise((done) => {
    const child = spawn(command[0]!, command.slice(1), { cwd, stdio: 'inherit' })
    child.on('exit', (code) => done(code ?? 1))
    child.on('error', () => done(1))
  })

/** Page types are rebuilt when app/ or routes/ changes; route types when routes/ or a controller changes. */
const PAGE_SOURCES = /^(app|routes)\//
const ROUTE_SOURCES = /^(routes\/|app\/Http\/Controllers\/)/

/**
 * Keeps resources/js/oriel/{pages.d.ts,routes.ts} current: once when Vite starts (serve and build), then on every
 * change to the server code in dev. Skipped under Vitest, and in an SSR build: `vite build && vite build --ssr` has
 * just written them in the client build, and `vite build --app` writes them in its client environment.
 */
export function typesPlugin(options: TypesOptions, run: CommandRunner = runCommand): Plugin {
  let root = process.cwd()
  let ssrBuild = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const pagesOutput = () => resolve(root, typeof options.pages === 'string' ? options.pages : 'resources/js/oriel/pages.d.ts')
  const command = options.command ?? [process.versions.bun === undefined ? 'node' : 'bun', 'oriel', 'route:types']

  const pages = async (log: (message: string) => void) => {
    if (options.pages === false) return
    const result = await generatePageTypes({ root, output: pagesOutput() })
    for (const warning of result.warnings) log(warning)
  }
  const routes = async () => {
    if (options.routes !== false) await run(command, root)
  }

  return {
    name: 'oriel:types',
    configResolved(config) {
      root = config.root
      ssrBuild = config.command === 'build' && Boolean(config.build?.ssr)
    },
    async buildStart() {
      if (process.env.VITEST !== undefined || ssrBuild || this.environment?.config.consumer === 'server') return
      await Promise.all([pages((message) => this.warn(message)), routes()])
    },
    configureServer(server) {
      if (process.env.VITEST !== undefined) return
      let pagesChanged = false
      let routesChanged = false
      const changed = (file: string) => {
        const path = relative(root, file).split('\\').join('/')
        pagesChanged ||= PAGE_SOURCES.test(path)
        routesChanged ||= ROUTE_SOURCES.test(path)
        if (!pagesChanged && !routesChanged) return
        clearTimeout(timer)
        timer = setTimeout(() => {
          const work: Array<Promise<void>> = []
          if (pagesChanged) work.push(pages((message) => server.config.logger.warn(message)))
          if (routesChanged) work.push(routes())
          pagesChanged = routesChanged = false
          void Promise.all(work).catch((error: unknown) => server.config.logger.error(String(error)))
        }, 200)
      }
      server.watcher.add([resolve(root, 'app'), resolve(root, 'routes')])
      server.watcher.on('add', changed)
      server.watcher.on('change', changed)
      server.watcher.on('unlink', changed)
    },
  }
}
