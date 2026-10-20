import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { buildKits } from '../../src/Oriel/CreateApp/compose'
import { createApp, isEmptyDir, nextSteps, readmeCommands, StepError, type CreateOptions, type Runner } from '../../src/Oriel/CreateApp/create'
import { KITS } from '../../src/Oriel/CreateApp/kits'

const root = join(import.meta.dirname, '../..')
const scratch = mkdtempSync(join(tmpdir(), 'oriel-create-'))
const kitsDir = join(scratch, 'kits')
let n = 0

beforeAll(() => {
  const catalog = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).devDependencies
  buildKits({ templates: join(root, 'src/Oriel/CreateApp/templates'), out: kitsDir, kits: KITS, catalog, version: '9.9.9' })
  return () => rmSync(scratch, { recursive: true, force: true })
})

const reports: string[] = []
afterEach(() => {
  reports.length = 0
})
const report = { step: (m: string) => reports.push(`step: ${m}`), warn: (m: string) => reports.push(`warn: ${m}`) }

function recorder(fail?: string): { run: Runner; calls: string[] } {
  const calls: string[] = []
  return {
    calls,
    run: async (command, args, cwd) => {
      calls.push(`${command} ${args.join(' ')}`)
      expect(cwd).toMatch(/app-\d+$/)
      if (fail && `${command} ${args.join(' ')}`.startsWith(fail)) throw new StepError(`${command} ${args.join(' ')} failed (exit code 1).`)
    },
  }
}

function options(overrides: Partial<CreateOptions> = {}): CreateOptions {
  const dir = join(scratch, `app-${++n}`)
  return { dir, name: 'blog', kit: 'api', pm: { name: 'pnpm', version: '10.34.5' }, install: false, git: false, overwrite: false, kitsDir, ...overrides }
}

const files = (dir: string) => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => statSync(join(dir, f)).isFile()).sort()

describe('the files', () => {
  test('every _gitignore becomes .gitignore (npm never packs .gitignore)', async () => {
    const o = options()
    await createApp(o, recorder().run, report)
    const all = files(o.dir)
    expect(all.filter((f) => f.endsWith('_gitignore'))).toEqual([])
    expect(all.filter((f) => f.endsWith('.gitignore'))).toEqual([
      '.gitignore', 'database/.gitignore', 'storage/app/private/.gitignore', 'storage/app/public/.gitignore',
      'storage/framework/cache/data/.gitignore', 'storage/framework/sessions/.gitignore', 'storage/framework/views/.gitignore', 'storage/logs/.gitignore',
    ])
    expect(readFileSync(join(o.dir, '.gitignore'), 'utf8')).toContain('\n.env\n')
    expect(statSync(join(o.dir, 'oriel')).mode & 0o111).not.toBe(0)
  })

  test('package.json is named after the app; .env is .env.example with APP_NAME; the CI matches the package manager', async () => {
    const o = options({ pm: { name: 'npm', version: '11.17.0' } })
    await createApp(o, recorder().run, report)
    const pkg = JSON.parse(readFileSync(join(o.dir, 'package.json'), 'utf8'))
    expect(pkg.name).toBe('blog')
    expect(pkg.packageManager).toBeUndefined()
    expect(pkg.allowScripts).toEqual({ esbuild: true, 'better-sqlite3': false })
    expect(pkg.dependencies['@orieljs/framework']).toBe('^9.9.9')
    const env = readFileSync(join(o.dir, '.env'), 'utf8')
    expect(env).toMatch(/^APP_NAME=blog$/m)
    expect(env).toMatch(/^APP_KEY=$/m)
    expect(env.replace(/^APP_NAME=.*$/m, '')).toBe(readFileSync(join(o.dir, '.env.example'), 'utf8').replace(/^APP_NAME=.*$/m, ''))
    expect(readFileSync(join(o.dir, '.github/workflows/ci.yml'), 'utf8')).toContain('      - run: npm ci\n')
    expect(existsSync(join(o.dir, 'pnpm-workspace.yaml'))).toBe(false)
  })

  test('a pnpm app gets pnpm-workspace.yaml with the allow-list and packageManager', async () => {
    const o = options()
    await createApp(o, recorder().run, report)
    expect(readFileSync(join(o.dir, 'pnpm-workspace.yaml'), 'utf8')).toBe('allowBuilds:\n  esbuild: true\n  better-sqlite3: false\n')
    expect(JSON.parse(readFileSync(join(o.dir, 'package.json'), 'utf8')).packageManager).toBe('pnpm@10.34.5')
  })

  test('no generated file carries the Oriel license, a lockfile or a .env from the templates', async () => {
    const o = options()
    await createApp(o, recorder().run, report)
    const all = files(o.dir)
    for (const file of ['LICENSE', 'NOTICE', 'pnpm-lock.yaml', 'layer.json']) expect(all).not.toContain(file)
    expect(JSON.parse(readFileSync(join(o.dir, 'package.json'), 'utf8')).license).toBeUndefined()
    expect(existsSync(join(kitsDir, 'api', '.env'))).toBe(false)
  })

  test('overwrite empties the target first but keeps .git', async () => {
    const o = options({ overwrite: true })
    mkdirSync(join(o.dir, '.git'), { recursive: true })
    writeFileSync(join(o.dir, 'old.txt'), 'old')
    expect(isEmptyDir(o.dir)).toBe(false)
    await createApp(o, recorder().run, report)
    expect(existsSync(join(o.dir, 'old.txt'))).toBe(false)
    expect(existsSync(join(o.dir, '.git'))).toBe(true)
    expect(isEmptyDir(join(scratch, 'missing'))).toBe(true)
  })
})

describe('the steps', () => {
  test('install: the package manager, then key:generate and migrate --force with the matching runtime', async () => {
    const node = recorder()
    await createApp(options({ install: true }), node.run, report)
    expect(node.calls).toEqual(['pnpm install', 'node oriel key:generate', 'node oriel migrate --force'])
    const bun = recorder()
    await createApp(options({ install: true, pm: { name: 'bun', version: '1.4.2' } }), bun.run, report)
    expect(bun.calls).toEqual(['bun install', 'bun oriel key:generate', 'bun oriel migrate --force'])
  })

  test('yarn: the first install writes the lockfile, which Yarn 2+ refuses under CI unless told (Yarn 1 ignores the flag)', async () => {
    for (const version of ['1.22.22', '4.18.1']) {
      const yarn = recorder()
      await createApp(options({ install: true, pm: { name: 'yarn', version } }), yarn.run, report)
      expect(yarn.calls).toEqual(['yarn install --no-immutable', 'node oriel key:generate', 'node oriel migrate --force'])
    }
  })

  test('a kit with a build script is built after migrating', async () => {
    const o = options({ install: true })
    const kit = join(kitsDir, 'api/package.json')
    const original = readFileSync(kit, 'utf8')
    writeFileSync(kit, JSON.stringify({ ...JSON.parse(original), scripts: { build: 'vite build' } }))
    try {
      const { run, calls } = recorder()
      await createApp(o, run, report)
      expect(calls).toEqual(['pnpm install', 'node oriel key:generate', 'node oriel migrate --force', 'pnpm run build'])
      expect(readFileSync(join(o.dir, '.github/workflows/ci.yml'), 'utf8')).toContain('      - run: pnpm build\n')
    } finally {
      writeFileSync(kit, original)
    }
  })

  test('--no-install runs nothing', async () => {
    const { run, calls } = recorder()
    await createApp(options(), run, report)
    expect(calls).toEqual([])
  })

  test('git: init, add and a first commit outside a repository; skipped inside one', async () => {
    const outside = recorder()
    await createApp(options({ git: true }), outside.run, report)
    expect(outside.calls).toEqual(['git init --quiet', 'git add --all', 'git commit --quiet --message Initial commit'])

    const repo = mkdtempSync(join(tmpdir(), 'oriel-repo-'))
    try {
      const { execFileSync } = await import('node:child_process')
      execFileSync('git', ['init', '--quiet'], { cwd: repo })
      const inside = recorder()
      await createApp({ ...options({ git: true }), dir: join(repo, 'nested', 'app-0') }, inside.run, report)
      expect(inside.calls).toEqual([])
      expect(reports).toContain('warn: Skipped git init: the app is inside a git repository already.')
    } finally {
      rmSync(repo, { recursive: true, force: true })
    }
  })

  test('a failed first commit is a warning, a failed install stops with the command', async () => {
    await createApp(options({ git: true }), recorder('git commit').run, report)
    expect(reports.at(-1)).toMatch(/^warn: Created the git repository, but the first commit failed/)
    await expect(createApp(options({ install: true }), recorder('pnpm install').run, report)).rejects.toThrow('pnpm install failed (exit code 1).')
  })

  test('a failed git init or add is a warning: the app is still finished, and git stops there', async () => {
    for (const failing of ['git init', 'git add']) {
      const { run, calls } = recorder(failing)
      await createApp(options({ git: true }), run, report)
      expect(reports.at(-1)).toMatch(/^warn: Skipped the first commit: git (init|add) .* failed/)
      expect(calls.some((call) => call.startsWith('git commit'))).toBe(false)
      if (failing === 'git init') expect(calls).toEqual(['git init --quiet'])
    }
  })

  test('an unknown kit folder fails before writing anything', async () => {
    const o = options({ kitsDir: join(scratch, 'nope') })
    await expect(createApp(o, recorder().run, report)).rejects.toThrow(/The api kit is missing/)
    expect(existsSync(o.dir)).toBe(false)
  })
})

describe('the README', () => {
  const text = ['    pnpm install', '    pnpm build', 'run `pnpm dev` next to it', '    pnpm test:bun    # the same suite on Bun', 'pnpm-workspace.yaml'].join('\n')
  const scripts = ['build', 'dev', 'test:bun']

  test("pnpm apps keep the kits' commands", () => {
    expect(readmeCommands(text, 'pnpm', scripts)).toBe(text)
  })

  test('npm, bun and yarn apps get their own commands', () => {
    expect(readmeCommands(text, 'npm', scripts)).toBe(['    npm install', '    npm run build', 'run `npm run dev` next to it', '    npm run test:bun    # the same suite on Bun', 'pnpm-workspace.yaml'].join('\n'))
    expect(readmeCommands(text, 'bun', scripts)).toBe(['    bun install', '    bun run build', 'run `bun run dev` next to it', '    bun run test:bun    # the same suite on Bun', 'pnpm-workspace.yaml'].join('\n'))
    expect(readmeCommands(text, 'yarn', scripts)).toBe(['    yarn install', '    yarn build', 'run `yarn dev` next to it', '    yarn test:bun    # the same suite on Bun', 'pnpm-workspace.yaml'].join('\n'))
  })

  test('a pnpm command that is not one of the app\'s scripts stays as written', () => {
    expect(readmeCommands('pnpm add zod, then pnpm dlx x; pnpm and npm', 'npm', scripts)).toBe('pnpm add zod, then pnpm dlx x; pnpm and npm')
  })

  test('createApp writes the README for the chosen package manager', async () => {
    const o = options({ kit: 'react', pm: { name: 'npm', version: '11.17.0' } })
    await createApp(o, recorder().run, report)
    const readme = readFileSync(join(o.dir, 'README.md'), 'utf8')
    expect(readme).toContain('    npm install\n')
    expect(readme).toContain('    npm run build\n')
    expect(readme).not.toMatch(/\bpnpm /)
  })

  test("the api kit's README names the chosen package manager's commands too", async () => {
    const commands: Record<string, string[]> = {}
    for (const name of ['pnpm', 'npm', 'bun'] as const) {
      const o = options({ kit: 'api', pm: { name } })
      await createApp(o, recorder().run, report)
      commands[name] = readFileSync(join(o.dir, 'README.md'), 'utf8').split('\n').filter((line) => /^\S+( run)? (start|test)$/.test(line))
    }
    expect(commands).toEqual({ pnpm: ['pnpm start', 'pnpm test'], npm: ['npm run start', 'npm run test'], bun: ['bun run start', 'bun run test'] })
  })
})

describe('next steps', () => {
  test('installed: cd, the dev server for browser kits, serve', () => {
    expect(nextSteps({ dir: '/work/blog', pm: { name: 'pnpm' }, install: true, build: true }, '/work')).toEqual([
      'cd blog', 'pnpm dev', 'node oriel serve --watch',
    ])
    expect(nextSteps({ dir: '/work/api', pm: { name: 'bun' }, install: true, build: false }, '/work')).toEqual(['cd api', 'bun oriel serve --watch'])
  })

  test('not installed: install, key:generate, migrate (and build) first', () => {
    expect(nextSteps({ dir: '/work/my app', pm: { name: 'npm' }, install: false, build: true }, '/work')).toEqual([
      'cd "my app"', 'npm install', 'node oriel key:generate', 'node oriel migrate', 'npm run build', 'npm run dev', 'node oriel serve --watch',
    ])
    expect(nextSteps({ dir: '/work', pm: { name: 'npm' }, install: true, build: false }, '/work')).toEqual(['node oriel serve --watch'])
  })

  test('every step is a plain command that pastes into any shell (no # comment: an interactive zsh passes it on as arguments)', () => {
    for (const name of ['pnpm', 'npm', 'yarn', 'bun'] as const) {
      for (const install of [true, false]) {
        const steps = nextSteps({ dir: '/work/blog', pm: { name }, install, build: true }, '/work')
        for (const step of steps) expect(step, step).not.toContain('#')
      }
    }
  })
})
