import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const CONFIG_FILE = /^(?!.*\.d\.ts$)([A-Za-z0-9_-]+)\.(ts|js|mjs)$/

/** Imports config/*.{ts,js,mjs}; each file's default export becomes config[<file name>]. */
export async function loadConfiguration(configPath: string): Promise<Record<string, unknown>> {
  if (!existsSync(configPath)) return {}
  const files = readdirSync(configPath).filter((f) => CONFIG_FILE.test(f)).sort()
  const config: Record<string, unknown> = {}
  for (const file of files) {
    const name = CONFIG_FILE.exec(file)![1]!
    const mod = (await import(pathToFileURL(join(configPath, file)).href)) as { default?: unknown }
    config[name] = mod.default ?? {}
  }
  return config
}
