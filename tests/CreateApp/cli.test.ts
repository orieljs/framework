import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'
import { HELP } from '../../src/Oriel/CreateApp/args'
import { main, packageRoot, type MainContext } from '../../src/Oriel/CreateApp/cli'
import { buildKits } from '../../src/Oriel/CreateApp/compose'
import { StepError, type Runner } from '../../src/Oriel/CreateApp/create'
import { KITS } from '../../src/Oriel/CreateApp/kits'

const root = join(import.meta.dirname, '../..')
const scratch = mkdtempSync(join(tmpdir(), 'oriel-cli-'))
const kitsDir = join(scratch, 'kits')
const calls: string[] = []

beforeAll(() => {
  const catalog = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).devDependencies
  buildKits({ templates: join(root, 'src/Oriel/CreateApp/templates'), out: kitsDir, kits: KITS, catalog, version: '9.9.9' })
})
afterAll(() => rmSync(scratch, { recursive: true, force: true }))
afterEach(() => {
  calls.length = 0
  vi.restoreAllMocks()
})

/** main() with no terminal, a recording runner and the composed kits; returns the exit code and what it printed. */
async function run(argv: string[], env: Record<string, string> = {}, tty = false, runner?: Runner): Promise<{ code: number; out: string }> {
  const printed: string[] = []
  const capture = (...args: unknown[]) => void printed.push(args.map(String).join(' '))
  vi.spyOn(console, 'log').mockImplementation(capture)
  vi.spyOn(console, 'error').mockImplementation(capture)
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => printed.push(String(chunk)) > 0)
  const context: MainContext = {
    argv,
    env: { npm_config_user_agent: 'npm/11.17.0 node/v24.19.0 darwin arm64', ...env },
    cwd: scratch,
    stdin: { isTTY: tty },
    stdout: { isTTY: tty },
    kitsDir,
    run: runner ?? (async (command, args) => void calls.push(`${command} ${args.join(' ')}`)),
  }
  const code = await main(context)
  vi.restoreAllMocks()
  return { code, out: printed.join('') }
}

test('the package root is the create-oriel-app folder', () => {
  expect(JSON.parse(readFileSync(join(packageRoot(), 'package.json'), 'utf8')).name).toBe('create-oriel-app')
})

test('Yarn 2+ unpacks the installer (yarn create), so its kits are real folders it can copy, not files in a zip', () => {
  expect(JSON.parse(readFileSync(join(root, 'src/Oriel/CreateApp/package.json'), 'utf8')).preferUnplugged).toBe(true)
})

test('--help and --version print and exit 0', async () => {
  expect(await run(['--help'])).toEqual({ code: 0, out: HELP })
  const { version } = JSON.parse(readFileSync(join(root, 'src/Oriel/CreateApp/package.json'), 'utf8'))
  expect(await run(['-v'])).toEqual({ code: 0, out: version })
})

test('a usage error prints one line and exits 1', async () => {
  const { code, out } = await run(['--inertia=ember'])
  expect(code).toBe(1)
  expect(out).toBe('create-oriel-app: Unknown Inertia framework "ember": use react, vue, svelte, solid, angular.\nRun create-oriel-app --help for the options.')
})

test('without a terminal and without a stack it stops before writing anything (never prompts)', async () => {
  const { code, out } = await run(['blog'])
  expect(code).toBe(1)
  expect(out).toContain('No stack chosen')
  expect(existsSync(join(scratch, 'blog'))).toBe(false)
  // CI set: no prompt even with TTYs.
  expect((await run(['blog'], { CI: 'true' }, true)).code).toBe(1)
})

test('--api --no-install --no-git writes the app and prints the next steps', async () => {
  const { code, out } = await run(['shop', '--api', '--no-install', '--no-git'])
  expect(code).toBe(0)
  expect(calls).toEqual([])
  expect(JSON.parse(readFileSync(join(scratch, 'shop/package.json'), 'utf8'))).toMatchObject({ name: 'shop', allowScripts: { esbuild: true } })
  expect(out).toContain('cd shop')
  expect(out).toContain('npm install')
  expect(out).toContain('node oriel key:generate')
  expect(out).toContain('Your api app is ready.')
})

test('an SSR kit prints only the commands you run while working, without the SSR server', async () => {
  const { code, out } = await run(['ssr-shop', '--inertia=react', '--no-install', '--no-git'])
  expect(code).toBe(0)
  expect(JSON.parse(readFileSync(join(scratch, 'ssr-shop/package.json'), 'utf8')).scripts.build).toContain('--ssr')
  expect(out).toContain('npm run dev')
  expect(out).toContain('node oriel serve --watch')
  expect(out).not.toContain('inertia:start-ssr')
})

test('--yes is React, with install (key, migrate) and git; a failing step exits 1 and names the command', async () => {
  const { code } = await run(['web', '--yes', '--pm=npm'])
  expect(code).toBe(0)
  expect(calls.slice(0, 3)).toEqual(['npm install', 'node oriel key:generate', 'node oriel migrate --force'])
  expect(existsSync(join(scratch, 'web/.gitignore'))).toBe(true)

  const failed = await run(['web2', '--api', '--pm=npm'], {}, false, async (command, args) => {
    if (command === 'npm') throw new StepError(`${command} ${args.join(' ')} failed (exit code 1).`)
  })
  expect(failed.code).toBe(1)
  expect(failed.out).toContain('npm install failed (exit code 1).')
})

test('ORIEL_PACKAGES_DIR points the app at local tarballs', async () => {
  const packs = join(scratch, 'packs')
  mkdirSync(packs)
  writeFileSync(join(packs, 'orieljs-framework-9.9.9.tgz'), '')
  const { code, out } = await run(['local', '--api', '--no-install', '--no-git', '--pm=bun'], { ORIEL_PACKAGES_DIR: packs })
  expect(code).toBe(0)
  expect(out).toContain('ORIEL_PACKAGES_DIR')
  const pkg = JSON.parse(readFileSync(join(scratch, 'local/package.json'), 'utf8'))
  expect(pkg.dependencies['@orieljs/framework']).toBe(`file:${join(packs, 'orieljs-framework-9.9.9.tgz')}`)
  expect(pkg.overrides['@orieljs/framework']).toBe(pkg.dependencies['@orieljs/framework'])
})
