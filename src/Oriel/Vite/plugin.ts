import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import inertia, { type InertiaPluginOptions } from '@inertiajs/vite'
import { defaultAllowedOrigins, loadEnv, type Plugin, type PluginOption, type ResolvedConfig, type UserConfig } from 'vite'
import { ANGULAR_TSCONFIG, angularLinker, angularTsconfig } from './angular'
import { devServerIndex, PLACEHOLDER_ORIGIN, resolveDevServerUrl } from './devServer'
import { entriesPlugin } from './entries'
import { frameworkPlugin, type Framework } from './frameworks'
import { ORIEL_INERTIA_FRAMEWORKS } from './inertiaFrameworks'
import { classMapRemover, obfuscatePlugins, type ObfuscateOptions } from './obfuscate'
import { REFRESH_PATHS, refreshPlugin } from './refresh'
import { typesPlugin, type TypesOptions } from './typesPlugin'

export interface OrielPluginOptions {
  /** The client entry points: 'resources/js/app.tsx', or several. */
  input: string | string[]
  /** The Inertia framework: loads its Vite plugin (@vitejs/plugin-react, …). Omit for a Live or API app. */
  framework?: Framework
  /** Options for the framework's Vite plugin. */
  frameworkOptions?: Record<string, unknown>
  /** The SSR entry (default: found by @inertiajs/vite, e.g. resources/js/ssr.tsx); false turns SSR off. Angular: always off. */
  ssr?: string | false
  /** @inertiajs/vite settings (pages shorthand, SSR server options, extra frameworks); false leaves it out. */
  inertia?: false | Omit<InertiaPluginOptions, 'ssr'>
  publicDirectory?: string
  buildDirectory?: string
  hotFile?: string
  ssrOutputDirectory?: string
  /** Full reloads when server files change: true for the defaults, or your own globs. */
  refresh?: boolean | string | string[]
  /** Page-prop and route types: true (default), false, or options. */
  types?: boolean | TypesOptions
  /**
   * Short, meaningless class names in production builds (CSS, scripts, and the HTML Oriel sends): true, or
   * `{ keep: [...] }` for names that must keep theirs. Default: false; the starter kits turn it on.
   */
  obfuscate?: boolean | ObfuscateOptions
}

interface Resolved {
  input: string | string[]
  ssr: string | false | undefined
  publicDirectory: string
  buildDirectory: string
  hotFile: string
  ssrOutputDirectory: string
}

const trimSlashes = (value: string) => value.replace(/^\/+|\/+$/g, '')

function resolveOptions(options: OrielPluginOptions): Resolved {
  if (options.input === undefined || (Array.isArray(options.input) && options.input.length === 0)) {
    throw new Error('@orieljs/vite: missing configuration for "input".')
  }
  const publicDirectory = trimSlashes(options.publicDirectory ?? 'public')
  const buildDirectory = trimSlashes(options.buildDirectory ?? 'build')
  if (publicDirectory === '') throw new Error('@orieljs/vite: publicDirectory must be a subdirectory, e.g. "public".')
  if (buildDirectory === '') throw new Error('@orieljs/vite: buildDirectory must be a subdirectory, e.g. "build".')
  return {
    input: options.input,
    ssr: options.framework === 'angular' ? false : options.ssr,
    publicDirectory,
    buildDirectory,
    hotFile: options.hotFile ?? join(publicDirectory, 'hot'),
    ssrOutputDirectory: trimSlashes(options.ssrOutputDirectory ?? 'bootstrap/ssr'),
  }
}

let exitHandlersBound = false

/**
 * Warnings every Oriel SSR build would print, about code the app doesn't own: @inertiajs/vite turns on SSR sourcemaps,
 * then rewrites the entry's `createInertiaApp({ pages })` without a sourcemap.
 */
const knownNoise = (log: { code?: string; plugin?: string }): boolean => log.code === 'SOURCEMAP_BROKEN' && log.plugin === '@inertiajs/vite'

/** laravel-vite-plugin for Oriel: backend integration, hot file, asset URLs, build layout. */
function corePlugin(resolved: Resolved): Plugin {
  let userConfig: UserConfig = {}
  let config: ResolvedConfig
  let devServerUrl: string | undefined
  let appUrl: string | undefined

  return {
    name: 'oriel',
    enforce: 'post',
    config(user, { command, mode }) {
      userConfig = user
      const ssr = Boolean(user.build?.ssr)
      const env = loadEnv(mode, user.envDir === false ? process.cwd() : (user.envDir ?? process.cwd()), '')
      appUrl = env.APP_URL
      const assetUrl = (env.ASSET_URL ?? '').replace(/\/+$/, '')
      const input = user.build?.rolldownOptions?.input ?? user.build?.rollupOptions?.input ?? (ssr ? (resolved.ssr === false ? undefined : resolved.ssr) : resolved.input)
      const userOnLog = user.build?.rolldownOptions?.onLog ?? user.build?.rollupOptions?.onLog
      return {
        base: user.base ?? (command === 'build' ? `${assetUrl}/${resolved.buildDirectory}/` : ''),
        publicDir: user.publicDir ?? false,
        build: {
          manifest: user.build?.manifest ?? (ssr ? false : 'manifest.json'),
          ssrManifest: user.build?.ssrManifest ?? (ssr ? 'ssr-manifest.json' : false),
          outDir: user.build?.outDir ?? (ssr ? resolved.ssrOutputDirectory : join(resolved.publicDirectory, resolved.buildDirectory)),
          rolldownOptions: {
            ...(input !== undefined && { input }),
            onLog(level, log, handler) {
              if (knownNoise(log)) return
              if (userOnLog) userOnLog(level, log, handler)
              else handler(level, log)
            },
          },
          assetsInlineLimit: user.build?.assetsInlineLimit ?? 0,
        },
        server: {
          origin: user.server?.origin ?? PLACEHOLDER_ORIGIN,
          cors: user.server?.cors ?? {
            origin: user.server?.origin ?? [defaultAllowedOrigins, ...(appUrl ? [appUrl] : []), /^https?:\/\/.*\.test(:\d+)?$/],
          },
        },
        resolve: {
          alias: Array.isArray(user.resolve?.alias)
            ? [...user.resolve.alias, { find: '@', replacement: '/resources/js' }]
            : { '@': '/resources/js', ...(user.resolve?.alias as Record<string, string> | undefined) },
        },
      }
    },
    configResolved(resolvedConfig) {
      config = resolvedConfig
    },
    transform(code) {
      if (config.command !== 'serve' || devServerUrl === undefined) return undefined
      return code.replaceAll(PLACEHOLDER_ORIGIN, devServerUrl)
    },
    configureServer(server) {
      const hotFile = resolve(config.root, resolved.hotFile)
      if (process.env.VITEST === undefined) {
        server.httpServer?.once('listening', () => {
          const address = server.httpServer?.address()
          if (address === null || address === undefined || typeof address === 'string') return
          devServerUrl = resolveDevServerUrl(address as AddressInfo, server.config, userConfig)
          mkdirSync(dirname(hotFile), { recursive: true })
          writeFileSync(hotFile, `${devServerUrl}${server.config.base.replace(/\/$/, '')}`)
          setTimeout(() => {
            server.config.logger.info(`\n  ORIEL  plugin v0.1.0`)
            server.config.logger.info(`  ➜  APP_URL: ${appUrl ?? 'undefined'}`)
          }, 100)
        })
        if (!exitHandlersBound) {
          const clean = () => {
            if (existsSync(hotFile)) rmSync(hotFile)
          }
          process.on('exit', clean)
          process.on('SIGINT', () => process.exit())
          process.on('SIGTERM', () => process.exit())
          process.on('SIGHUP', () => process.exit())
          exitHandlersBound = true
        }
      }
      return () =>
        server.middlewares.use((request, response, next) => {
          if (request.url !== '/index.html') return next()
          response.statusCode = 404
          response.setHeader('Content-Type', 'text/html; charset=utf-8')
          response.end(devServerIndex(appUrl))
        })
    },
  }
}

/**
 * The Oriel Vite plugin: `plugins: [oriel({ input: 'resources/js/app.tsx', framework: 'react' })]`.
 * It adds the framework's plugin, @inertiajs/vite (page resolution, SSR build and dev SSR), full reloads for server
 * files, and the generated page and route types.
 */
export function oriel(options: OrielPluginOptions): PluginOption[] {
  const resolved = resolveOptions(options)
  const plugins: PluginOption[] = [corePlugin(resolved)]
  if (options.framework === 'angular') {
    // Analog's tsconfig is the app's Angular one (resources/js), and its production builds link the adapter's code.
    const frameworkOptions = { tsconfig: ANGULAR_TSCONFIG, ...options.frameworkOptions }
    plugins.push(frameworkPlugin('angular', frameworkOptions), angularTsconfig(frameworkOptions.tsconfig), angularLinker())
  } else if (options.framework !== undefined) {
    plugins.push(frameworkPlugin(options.framework, options.frameworkOptions))
  }
  if (options.framework !== undefined && options.inertia !== false) {
    plugins.push(
      inertia({
        ...options.inertia,
        // The Oriel adapters first: @inertiajs/vite finds the framework by the package createInertiaApp comes from.
        frameworks: [...ORIEL_INERTIA_FRAMEWORKS, ...[options.inertia?.frameworks ?? []].flat()],
        ssr: resolved.ssr === undefined ? undefined : resolved.ssr,
      }),
    )
    plugins.push(entriesPlugin({ input: resolved.input, ssr: resolved.ssr }))
  }
  const refresh = options.refresh ?? true
  if (refresh !== false) plugins.push(refreshPlugin(refresh === true ? REFRESH_PATHS : [refresh].flat()))
  const types = options.types ?? true
  if (types !== false && options.framework !== undefined) plugins.push(typesPlugin(types === true ? {} : types))
  if (options.obfuscate !== undefined && options.obfuscate !== false) {
    plugins.push(...obfuscatePlugins(options.obfuscate === true ? {} : options.obfuscate))
  } else {
    plugins.push(classMapRemover())
  }
  return plugins
}
