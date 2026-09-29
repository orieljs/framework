import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { AccessGate, PolicyClass } from './Access/Gate'

const POLICY_FILE = /^([A-Za-z0-9_]+)Policy\.(ts|mts|js|mjs)$/

/**
 * Policy auto-discovery (Laravel's guessPolicyNamesUsing): `app/Policies/PostPolicy.ts` authorizes models named
 * `Post`. The policy is the default export, or the export named after the file. Returns the model names found.
 */
export async function discoverPolicies(directory: string, gate: AccessGate): Promise<string[]> {
  const files = await readdir(directory).catch(() => [] as string[])
  const found: string[] = []
  for (const file of files.sort()) {
    const match = POLICY_FILE.exec(file)
    if (match === null || file.endsWith('.d.ts')) continue
    const module = (await import(pathToFileURL(join(directory, file)).href)) as Record<string, unknown>
    const policy = module.default ?? module[`${match[1]}Policy`]
    if (typeof policy !== 'function') continue
    gate.discoveredPolicy(match[1]!, policy as PolicyClass)
    found.push(match[1]!)
  }
  return found
}
