import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { Command } from '@orieljs/console'
import { Application, ClassRegistry, ConfigRepository, ConsoleKernel, Router, ValidationFactory, ViewFactory, type Container } from '@orieljs/contracts'
import { currentContainer, inject } from '@orieljs/container'
import { routeListRows } from '@orieljs/http'
import { pageNames } from '@orieljs/inertia'
import { Component, componentFiles, componentName, describeComponent } from '@orieljs/live'
import { builtinRules } from '@orieljs/validation'
import { Factory, FileViewFinder } from '@orieljs/view'
import { commandSection, configSection, envSection, viewSection } from './sections'
import type { IdeInfo } from './types'

const posix = (path: string) => path.split(sep).join('/')
const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : null)

/**
 * `oriel ide:info`: the app described for editors, as one line of JSON (the OrielJS extension for VS Code reads it).
 * What the app's own code prints while it is described (a component's constructor, say) goes to stderr, so the
 * document is the last line on stdout.
 */
export class IdeInfoCommand extends Command {
  override readonly signature = 'ide:info {--pretty : Indent the JSON}'
  override description = 'Describe the application for editors, as JSON'

  override handle(): number {
    const methods = ['log', 'info', 'debug'] as const
    const saved = methods.map((method) => console[method])
    for (const method of methods) console[method] = (...args: unknown[]) => console.error(...args)
    let info: IdeInfo
    try {
      info = describe(inject(Application), currentContainer()!)
    } finally {
      methods.forEach((method, i) => (console[method] = saved[i]!))
    }
    this.line(this.option('pretty') ? JSON.stringify(info, null, 2) : JSON.stringify(info))
    return 0
  }
}

/** A component whose constructor throws (it reads the request, say) is listed without its actions; the rest goes on. */
function describeSafely(name: string, cls: new () => Component): { actions: string[]; properties: string[] } {
  try {
    return describeComponent(cls)
  } catch (error) {
    console.error(`ide:info: the Live component [${name}] couldn't be built to read its actions: ${error instanceof Error ? error.message : String(error)}`)
    return { actions: [], properties: [] }
  }
}

function describe(app: Application, container: Container): IdeInfo {
  const optional = <T>(token: Parameters<Container['make']>[0] & { readonly __type?: T }) => (container.bound(token) ? (container.make(token) as T) : undefined)
  const basePath = app.basePath()
  const config = optional<ConfigRepository>(ConfigRepository)
  const get = <T>(key: string, fallback: T): T => (config ? config.get<T>(key, fallback) : fallback)
  const relativeTo = (file: string) => posix(relative(basePath, file))

  const configDirectory = app.configPath()
  const configFiles = existsSync(configDirectory) ? readdirSync(configDirectory).filter((file) => /\.(ts|js|mjs)$/.test(file)).map((file) => relativeTo(join(configDirectory, file))) : []

  const factory = optional<ViewFactory>(ViewFactory)
  const finder = factory instanceof Factory ? factory.getFinder() : undefined

  const registry = optional<ClassRegistry>(ClassRegistry)
  const classPath = get('live.class_path', app.appPath('Live'))
  const live = registry
    ? componentFiles(classPath).flatMap((file) => {
        const name = componentName(file)
        if (!registry.has(name)) return []
        const cls = registry.resolve(name) as unknown
        if (typeof cls !== 'function' || !(cls.prototype instanceof Component)) return []
        return [{ name, file: relativeTo(join(classPath, file)), ...describeSafely(name, cls as new () => Component) }]
      })
    : []

  const validation = optional<ValidationFactory & { ruleNames?(): string[] }>(ValidationFactory)
  const pagePaths = get<string[]>('inertia.pages.paths', [])
  const inertia = pagePaths.some((path) => existsSync(path)) ? { pages: pageNames(pagePaths, get<string[]>('inertia.pages.extensions', [])).map((page) => ({ name: page.name, file: relativeTo(page.file) })) } : null

  return {
    schema: 1,
    oriel: { version: app.version, runtime: process.versions.bun ? 'bun' : 'node', runtimeVersion: process.versions.bun ?? process.versions.node, environment: app.environment(), basePath },
    commands: commandSection(inject(ConsoleKernel).all()),
    routes: container.bound(Router) ? routeListRows(container.make(Router).getRoutes()) : [],
    config: config ? configSection(config.all(), configFiles) : [],
    env: envSection(read(join(basePath, '.env')), read(join(basePath, '.env.example'))),
    views: finder ? viewSection(finder.getPaths(), finder.getHints(), FileViewFinder.defaultExtensions, basePath) : [],
    live,
    rules: typeof validation?.ruleNames === 'function' ? validation.ruleNames() : Object.keys(builtinRules).sort(),
    inertia,
  }
}
