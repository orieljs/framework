/**
 * The runtime that runs the app's `oriel`: the setting when there is one, else Bun for an app with a Bun lockfile or
 * scripts that run `bun oriel` (create-oriel-app writes them so for Bun), else Node.
 */
export function detectRuntime(files: string[], scripts: Record<string, string>, setting?: 'node' | 'bun'): 'node' | 'bun' {
  if (setting) return setting
  if (files.includes('bun.lock') || files.includes('bun.lockb')) return 'bun'
  if (Object.values(scripts).some((script) => /\bbun oriel\b/.test(script))) return 'bun'
  return 'node'
}

/** An Oriel app: an `oriel` file beside a package.json that depends on @orieljs/framework. */
export function isOrielApp(packageJson: unknown, hasOrielFile: boolean): boolean {
  if (!hasOrielFile || typeof packageJson !== 'object' || packageJson === null) return false
  const dependencies = (packageJson as { dependencies?: unknown }).dependencies
  return typeof dependencies === 'object' && dependencies !== null && '@orieljs/framework' in dependencies
}
