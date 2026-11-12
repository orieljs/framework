import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Application, Command, ConsoleKernel } from '@orieljs/contracts'
import { RoutingPaths } from '@orieljs/contracts'

function sourceFiles(directory: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) files.push(...sourceFiles(path))
    else if (/\.(ts|js|mts|mjs)$/.test(entry.name) && !/\.d\.[mc]?ts$/.test(entry.name)) files.push(path)
  }
  return files.sort()
}

/**
 * Laravel 11 registers every command class in app/Console/Commands. An export counts when its prototype has
 * handle() and an instance has a string signature; anything else in those files is skipped.
 */
export async function discoverCommands(kernel: ConsoleKernel, directory: string): Promise<void> {
  if (!existsSync(directory)) return
  for (const file of sourceFiles(directory)) {
    const module = (await import(pathToFileURL(file).href)) as Record<string, unknown>
    for (const exported of Object.values(module)) {
      if (typeof exported !== 'function') continue
      const prototype = (exported as { prototype?: { handle?: unknown } }).prototype
      if (typeof prototype?.handle !== 'function') continue
      const commandClass = exported as new () => Command
      if (typeof new commandClass().signature === 'string') kernel.register(commandClass)
    }
  }
}

let generation = 0

/**
 * Loads routes/console.ts for this app. The counter query gives every app a fresh module (ESM caches by URL), and
 * app.run() makes the Artisan/Schedule facades in the file resolve to this app. A default-exported function is
 * called with the kernel.
 */
export async function loadConsoleRoutes(app: Application, kernel: ConsoleKernel): Promise<void> {
  if (!app.bound(RoutingPaths)) return
  const file = app.make(RoutingPaths).console
  if (!file || !existsSync(file)) return
  const url = `${pathToFileURL(file).href}?oriel-console=${++generation}`
  await app.run(async () => {
    const module = (await import(url)) as { default?: unknown }
    if (typeof module.default === 'function') await (module.default as (kernel: ConsoleKernel) => unknown)(kernel)
  })
}
