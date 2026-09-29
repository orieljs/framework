import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const created: string[] = []

/**
 * A throwaway application folder holding `files` (path → content). It lives inside tests/ rather than the OS temp
 * folder, so route files in it can import the workspace packages. Remove it with removeTempApps() in afterEach.
 */
export function makeTempApp(files: Record<string, string>): string {
  const base = mkdtempSync(join(import.meta.dirname, '.tmp-app-'))
  created.push(base)
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(base, path)), { recursive: true })
    writeFileSync(join(base, path), content)
  }
  return base
}

export function removeTempApps(): void {
  for (const base of created.splice(0)) rmSync(base, { recursive: true, force: true })
}
