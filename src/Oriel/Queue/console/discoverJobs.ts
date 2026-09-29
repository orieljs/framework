import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Class, ClassRegistry } from '@orieljs/contracts'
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
