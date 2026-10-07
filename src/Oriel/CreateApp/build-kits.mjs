#!/usr/bin/env node
// Composes the starter kits into dist/kits (the package build runs it after tsup). Node runs the TypeScript sources
// directly (type stripping, Node 22.18 and later).
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildKits } from './compose.ts'
import { KITS } from './kits.ts'

const here = import.meta.dirname
const catalog = JSON.parse(readFileSync(join(here, '../../../package.json'), 'utf8')).devDependencies
const { version } = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'))
// A git-ignored stray (a .env with an APP_KEY, a database file) would be packed with the kits: refuse them.
const templates = join(here, 'templates')
let stray = ''
try {
  stray = execFileSync('git', ['ls-files', '--others', '--', templates], { cwd: here, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
} catch {
  // Not a git checkout, or git is missing: nothing to check.
}
if (stray) {
  console.error(`Untracked files in templates/ would be packed into the kits; remove or commit them:\n${stray.split('\n').map((f) => `  ${f}`).join('\n')}`)
  process.exit(1)
}
buildKits({ templates, out: join(here, 'dist/kits'), kits: KITS, catalog, version })
console.log(`Composed ${Object.keys(KITS).length} kits into dist/kits.`)
