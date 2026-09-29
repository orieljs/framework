import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const CONFIG_FILE = /^(?!.*\.d\.ts$)([A-Za-z0-9_-]+)\.(ts|js|mjs)$/

/** Copies plain objects and arrays; class instances, functions and other values are kept by reference. */
function clonePlain<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item: unknown) => clonePlain(item)) as T
  if (typeof value === 'object' && value !== null) {
    const proto = Object.getPrototypeOf(value) as unknown
    if (proto !== Object.prototype && proto !== null) return value
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clonePlain(item)])) as T
  }
  return value
}

/**
 * Imports config/*.{ts,js,mjs}; each file's default export becomes config[<file name>].
 * Config files are cached ES modules, so every call returns fresh copies (apps in one process never share config state).
 */
export async function loadConfiguration(configPath: string): Promise<Record<string, unknown>> {
  if (!existsSync(configPath)) return {}
  const files = readdirSync(configPath).filter((f) => CONFIG_FILE.test(f)).sort()
  const config: Record<string, unknown> = {}
  for (const file of files) {
    const name = CONFIG_FILE.exec(file)![1]!
    const mod = (await import(pathToFileURL(join(configPath, file)).href)) as { default?: unknown }
    config[name] = clonePlain(mod.default ?? {})
  }
  return config
}
