import { versionAtLeast, type PackageManager } from './packageManager'

export interface WorkflowOptions {
  pm: PackageManager
  /** The app has a `build` script (the browser kits): CI builds the assets too. */
  build: boolean
}

interface Commands {
  setup: string[]
  install: string
  run: (script: string) => string
}

/** Per package manager: how CI sets it up, installs from the lockfile and runs a script. */
function commands(pm: PackageManager): Commands {
  const node = (cache: string, extra: string[] = []) => [
    ...extra,
    '      - uses: actions/setup-node@v4',
    '        with:',
    "          node-version: ${{ matrix.runtime == 'node22' && 22 || 24 }}",
    `          cache: ${cache}`,
    '      - uses: oven-sh/setup-bun@v2',
    "        if: matrix.runtime == 'bun'",
  ]
  switch (pm.name) {
    case 'pnpm':
      return { setup: node('pnpm', ['      - uses: pnpm/action-setup@v4']), install: 'pnpm install --frozen-lockfile', run: (s) => `pnpm ${s}` }
    case 'npm':
      return { setup: node('npm'), install: 'npm ci', run: (s) => (s === 'test' ? 'npm test' : `npm run ${s}`) }
    case 'yarn': {
      const berry = pm.version !== undefined && versionAtLeast(pm.version, '2.0.0')
      return berry
        ? { setup: node('yarn', ['      - run: corepack enable']), install: 'yarn install --immutable', run: (s) => `yarn ${s}` }
        : { setup: node('yarn'), install: 'yarn install --frozen-lockfile', run: (s) => `yarn ${s}` }
    }
    case 'bun':
      // Node too: tools with a node shebang (tsc, vite) run on it.
      return {
        setup: ['      - uses: oven-sh/setup-bun@v2', '      - uses: actions/setup-node@v4', '        with:', '          node-version: 24'],
        install: 'bun install --frozen-lockfile',
        run: (s) => `bun run ${s}`,
      }
  }
}

/**
 * The app's .github/workflows/ci.yml: install from the lockfile, set up .env and the database, typecheck, test, build
 * (browser kits) and check that the app serves. Node 22, Node 24 and Bun; a Bun app runs on Bun only.
 */
export function ciWorkflow(options: WorkflowOptions): string {
  const { pm } = options
  const bunOnly = pm.name === 'bun'
  const c = commands(pm)
  const lines = [
    'name: CI',
    'on: [push, pull_request]',
    'permissions:',
    '  contents: read',
    'jobs:',
    '  test:',
    '    runs-on: ubuntu-latest',
    '    timeout-minutes: 15',
    ...(bunOnly
      ? ['    env:', '      RUNTIME: bun']
      : [
          '    strategy:',
          '      fail-fast: false',
          '      matrix:',
          '        runtime: [node22, node24, bun]',
          '    env:',
          "      RUNTIME: ${{ matrix.runtime == 'bun' && 'bun' || 'node' }}",
        ]),
    '    steps:',
    '      - uses: actions/checkout@v4',
    ...c.setup,
    `      - run: ${c.install}`,
    '      - run: cp .env.example .env',
    '      - run: $RUNTIME oriel key:generate',
    '      - run: $RUNTIME oriel migrate --force',
    `      - run: ${c.run('typecheck')}`,
    ...(bunOnly
      ? [`      - run: ${c.run('test:bun')}`]
      : [`      - run: ${c.run('test')}`, "        if: matrix.runtime != 'bun'", `      - run: ${c.run('test:bun')}`, "        if: matrix.runtime == 'bun'"]),
    ...(options.build ? [`      - run: ${c.run('build')}`] : []),
    '      - name: Serve the app',
    '        run: |',
    '          ($RUNTIME oriel serve --port=8000 >server.log 2>&1 &)',
    '          for i in $(seq 1 30); do curl -sf --max-time 5 http://127.0.0.1:8000/up >/dev/null && break; sleep 1; done',
    '          curl -sf --max-time 5 http://127.0.0.1:8000/up',
    '      - name: Print the server log',
    '        if: failure()',
    '        run: cat server.log || true',
  ]
  return `${lines.join('\n')}\n`
}
