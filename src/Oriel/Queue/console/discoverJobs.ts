import { existsSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Application, ClassRegistry as ClassRegistryToken, type Class, type ClassRegistry, type Container } from '@orieljs/contracts'
import { JobSerializationError } from '../errors'
import { classNameOf } from '../serialization'

const EXTENSIONS = ['.ts', '.js', '.mts', '.mjs']

function files(directory: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(directory).sort()) {
    const path = join(directory, entry)
    if (statSync(path).isDirectory()) found.push(...files(path))
    else if (EXTENSIONS.some((extension) => entry.endsWith(extension)) && !entry.endsWith('.d.ts')) found.push(path)
  }
  return found
}

/** The app directories whose classes travel inside wrapper jobs (queued listeners, mailables, notifications). */
export const WORKER_DISCOVERY_DIRECTORIES = ['Events', 'Listeners', 'Mail', 'Notifications'] as const

const isClass = (value: unknown): value is Class<unknown> =>
  typeof value === 'function' && /^class[\s{]/.test(Function.prototype.toString.call(value))

const isJobClass = (value: Class<unknown>): boolean => typeof (value.prototype as { handle?: unknown }).handle === 'function'

/**
 * Imports every module under `directory` (recursively) and registers each exported class that passes `filter`
 * (every class by default) under its own name, so a worker process can restore objects it never created itself.
 * Returns the registered names. A missing directory registers nothing. A name already taken by a different class
 * (classNameOf) rejects with a JobSerializationError naming the class and suggesting an explicit namespaced
 * registration, instead of surfacing the ClassRegistry's bare collision error.
 */
export async function discoverClasses(
  directory: string,
  registry: ClassRegistry,
  filter: (cls: Class<unknown>) => boolean = () => true,
): Promise<string[]> {
  if (!existsSync(directory)) return []
  const names: string[] = []
  for (const file of files(directory)) {
    const module = (await import(pathToFileURL(file).href)) as Record<string, unknown>
    for (const exported of Object.values(module)) {
      if (isClass(exported) && filter(exported)) names.push(classNameOf(registry, exported))
    }
  }
  return names
}

/** Registers the exported classes under `directory` that have a handle() method (app/Jobs). */
export function discoverJobs(directory: string, registry: ClassRegistry): Promise<string[]> {
  return discoverClasses(directory, registry, isJobClass)
}

const ready = new WeakMap<ClassRegistry, Promise<void>>()

/**
 * Registers the app's classes a worker may have to restore: those exported under app/Jobs (with a handle() method) and
 * under the WORKER_DISCOVERY_DIRECTORIES. A class keeps its bare name unless another class found there, not yet named,
 * has it too; then each is named by its folder (`Events.OrderShipped`, `Mail.OrderShipped`, `Mail.Orders.Shipped`).
 * A class registered explicitly keeps that name. The worker and the dispatching process both run this, so they agree.
 */
export function registerAppClasses(appPath: string, registry: ClassRegistry): Promise<void> {
  const running = discover(appPath, registry)
  ready.set(registry, running)
  return running
}

async function discover(appPath: string, registry: ClassRegistry): Promise<void> {
  const found: Array<{ cls: Class<unknown>; folder: string }> = []
  const seen = new Set<Class<unknown>>()
  for (const directory of ['Jobs', ...WORKER_DISCOVERY_DIRECTORIES]) {
    const root = join(appPath, directory)
    if (!existsSync(root)) continue
    for (const file of files(root)) {
      let module: Record<string, unknown>
      try {
        module = (await import(pathToFileURL(file).href)) as Record<string, unknown>
      } catch (error) {
        // One module that fails to load (an SDK set up at import, without its credentials) mustn't stop every dispatch:
        // its classes can't travel in a job, the rest can.
        console.warn(`Oriel couldn't load ${relative(appPath, file)} to name its classes for the queue: ${error instanceof Error ? error.message : String(error)}`)
        continue
      }
      const folder = relative(appPath, dirname(file)).split(sep).join('.')
      for (const exported of Object.values(module)) {
        if (!isClass(exported) || seen.has(exported) || (directory === 'Jobs' && !isJobClass(exported))) continue
        seen.add(exported)
        found.push({ cls: exported, folder })
      }
    }
  }
  const unnamed = found.filter(({ cls }) => registry.nameOf(cls) === undefined)
  const sharing = new Map<string, number>()
  for (const { cls } of unnamed) sharing.set(cls.name, (sharing.get(cls.name) ?? 0) + 1)
  for (const { cls, folder } of unnamed) {
    if ((sharing.get(cls.name) ?? 0) > 1) {
      registry.register(cls, `${folder}.${cls.name}`)
      continue
    }
    try {
      classNameOf(registry, cls)
    } catch (error) {
      // The bare name belongs to a class outside these folders: fall back to the folder name.
      if (!(error instanceof JobSerializationError)) throw error
      registry.register(cls, `${folder}.${cls.name}`)
    }
  }
}

/**
 * Before a process builds its first payload: its app classes get the names a worker gives them (registerAppClasses).
 * Runs once per registry; a container with no Application (a bare test) has no app folders to read.
 */
export async function ensureAppClasses(container: Container): Promise<void> {
  const registry = container.make(ClassRegistryToken)
  let running = ready.get(registry)
  if (running === undefined) {
    running = container.bound(Application) ? registerAppClasses(container.make(Application).appPath(), registry) : Promise.resolve()
    // A discovery that failed isn't kept: the next dispatch tries again.
    running = running.catch((error: unknown) => {
      ready.delete(registry)
      throw error
    })
    ready.set(registry, running)
  }
  await running
}
