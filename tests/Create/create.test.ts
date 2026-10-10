import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'

const root = join(import.meta.dirname, '../..')
const bin = join(root, 'src/Oriel/Create/index.ts')
const manifest = (folder: string) => JSON.parse(readFileSync(join(root, 'src/Oriel', folder, 'package.json'), 'utf8'))

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/**
 * @orieljs/create as a package manager unpacks it: the bin in its package folder (outside node_modules, where Node
 * strips the types of index.ts), and create-oriel-app in the package's node_modules with `binPath` as its bin (a
 * stand-in that prints what it was given and exits with 3). Without `binPath`, no create-oriel-app is installed.
 */
function installed(binPath?: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-create-'))
  dirs.push(dir)
  const pkg = join(dir, 'package')
  mkdirSync(pkg, { recursive: true })
  writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@orieljs/create', type: 'module' }))
  copyFileSync(bin, join(pkg, 'index.ts'))
  if (binPath !== undefined) {
    const app = join(pkg, 'node_modules/create-oriel-app')
    mkdirSync(join(app, binPath, '..'), { recursive: true })
    writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'create-oriel-app', type: 'module', bin: { 'create-oriel-app': binPath } }))
    writeFileSync(
      join(app, binPath),
      'process.stdout.write(JSON.stringify({ argv: process.argv.slice(2), agent: process.env.npm_config_user_agent }))\nprocess.exitCode = 3\n',
    )
  }
  return join(pkg, 'index.ts')
}

// pnpm's NODE_PATH would let the bin find the workspace's create-oriel-app: a user's machine has no such path.
const { NODE_PATH: _workspace, ...env } = process.env

// Bun installs an import from npm when no node_modules folder is found: the stand-in packages must be all there is.
const runtimeFlags = process.versions.bun === undefined ? [] : ['--no-install']

/** Runs the bin the way `npm create @orieljs` does: the same runtime, with the user's arguments. */
const run = (script: string, args: string[]) =>
  spawnSync(process.execPath, [...runtimeFlags, script, ...args], {
    encoding: 'utf8',
    env: { ...env, npm_config_user_agent: 'npm/11.17.0 node/v24.19.0 darwin arm64' },
  })

describe('the create bin', () => {
  test('runs the installed create-oriel-app bin with the same arguments, environment and exit code', () => {
    const result = run(installed('./dist/index.js'), ['blog', '--inertia=vue', '--no-git'])
    expect(result.stderr).toBe('')
    expect(JSON.parse(result.stdout)).toEqual({ argv: ['blog', '--inertia=vue', '--no-git'], agent: 'npm/11.17.0 node/v24.19.0 darwin arm64' })
    expect(result.status).toBe(3)
  })

  test("finds the bin through create-oriel-app's package.json, wherever it points", () => {
    const result = run(installed('./cli/start.mjs'), ['--help'])
    expect(JSON.parse(result.stdout).argv).toEqual(['--help'])
  })

  test('says what is wrong when create-oriel-app is missing', () => {
    const result = run(installed(), ['blog'])
    expect(result.status).toBe(1)
    expect(result.stderr).toBe('@orieljs/create could not find create-oriel-app, which it runs: reinstall @orieljs/create.\n')
  })
})

describe('the package', () => {
  test('is the create bin of @orieljs/create, depending on create-oriel-app at exactly its own version', () => {
    const create = manifest('Create')
    expect(create.name).toBe('@orieljs/create')
    expect(create.bin).toEqual({ create: './dist/index.js' })
    // workspace:* is written as the exact version when packed, and the fixed version group keeps both versions equal.
    expect(create.dependencies).toEqual({ 'create-oriel-app': 'workspace:*' })
    expect(create.version).toBe(manifest('CreateApp').version)
    const changesets = JSON.parse(readFileSync(join(root, '.changeset/config.json'), 'utf8'))
    expect(changesets.fixed).toContainEqual(expect.arrayContaining(['@orieljs/*', 'create-oriel-app']))
  })

  test('the bin imports node:* only', () => {
    const imports = [...readFileSync(bin, 'utf8').matchAll(/from '([^']+)'/g)].map((match) => match[1])
    expect(imports.length).toBeGreaterThan(0)
    for (const name of imports) expect(name).toMatch(/^node:/)
  })
})
