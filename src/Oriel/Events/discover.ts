import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Class, ClassRegistry, EventDispatcher } from '@orieljs/contracts'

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

type DiscoverableListener = Class<{ handle(...args: unknown[]): unknown }> & {
  listensTo: Class<unknown> | string | Array<Class<unknown> | string>
}

/**
 * A discoverable listener class: has a handle() method (any listener class does) and a static `listensTo` field
 * naming the event(s) it handles. TS erases parameter types at runtime, so — unlike Laravel's reflection on
 * handle()'s parameter type — Oriel listeners declare what they listen to explicitly:
 *   export class SendWelcomeEmail {
 *     static listensTo = UserRegistered            // a class, a string, or an array of either
 *     async handle(event: UserRegistered) { ... }
 *   }
 * Any other export (a helper function, a plain type) is silently skipped, not every export in a listener file is
 * necessarily a listener.
 */
const isDiscoverableListener = (value: unknown): value is DiscoverableListener =>
  typeof value === 'function' &&
  typeof (value.prototype as { handle?: unknown } | undefined)?.handle === 'function' &&
  'listensTo' in value

/** Classes already `listen()`ed by discovery itself, per dispatcher — so re-running discovery is a no-op. */
const discoveredByDispatcher = new WeakMap<EventDispatcher, WeakSet<Class<unknown>>>()

/**
 * Imports every module under `directory` (recursively), registers each discoverable listener class into `registry`
 * and calls `dispatcher.listen()` for it. Returns the registered names. Safe to call more than once for the same
 * `dispatcher` (a worker process re-importing the same files re-registers each class in `ClassRegistry` — already
 * idempotent — but is not `listen()`ed again).
 */
export async function discoverListeners(directory: string, dispatcher: EventDispatcher, registry: ClassRegistry): Promise<string[]> {
  if (!existsSync(directory)) return []
  let discovered = discoveredByDispatcher.get(dispatcher)
  if (!discovered) {
    discovered = new WeakSet()
    discoveredByDispatcher.set(dispatcher, discovered)
  }
  const names: string[] = []
  for (const file of files(directory)) {
    const module = (await import(pathToFileURL(file).href)) as Record<string, unknown>
    for (const exported of Object.values(module)) {
      if (!isDiscoverableListener(exported)) continue
      names.push(registry.nameOf(exported) ?? registry.register(exported))
      if (discovered.has(exported)) continue
      discovered.add(exported)
      const events = Array.isArray(exported.listensTo) ? exported.listensTo : [exported.listensTo]
      dispatcher.listen(events as never, exported as never)
    }
  }
  return names
}
