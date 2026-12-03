// Next.js: `create-next-app` with bench/apps/next copied over, built once with `next build`, served by `next start`
// (one process, its default). pg for the database, the session in an iron-session cookie.
import { randomBytes } from 'node:crypto'
import { cpSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { run, startServer, stopPorts } from '../process.mjs'

const PORT = 8704
const dir = (ctx) => join(ctx.work, 'next')
const quiet = { NEXT_TELEMETRY_DISABLED: '1' }

export default {
  name: 'next',
  ports: [PORT],
  processes: 'one',
  databases: ['pg'],
  async setup(ctx) {
    rmSync(dir(ctx), { recursive: true, force: true })
    const flags = ['--ts', '--app', '--no-tailwind', '--no-eslint', '--no-src-dir', '--import-alias', '@/*', '--use-npm', '--disable-git', '--yes', '--no-agent-feedback']
    run('npx', ['--yes', 'create-next-app@latest', dir(ctx), ...flags], { env: quiet })
    run('npm', ['install', 'pg', 'iron-session'], { cwd: dir(ctx) })
    run('npm', ['install', '--save-dev', '@types/pg'], { cwd: dir(ctx) })
    cpSync(join(ctx.root, 'bench/apps/next'), dir(ctx), { recursive: true })
    run('npx', ['next', 'build'], { cwd: dir(ctx), env: quiet })
  },
  async start(ctx) {
    if (!existsSync(join(dir(ctx), '.next/BUILD_ID'))) throw new Error('Next.js has no production build: run with --setup.')
    startServer('npx', ['next', 'start', '-p', String(PORT), '-H', '127.0.0.1'], {
      cwd: dir(ctx),
      env: { ...quiet, DATABASE_URL: ctx.pgUrl, SESSION_SECRET: randomBytes(32).toString('hex') },
      log: join(dir(ctx), 'server.log'),
    })
  },
  async stop() {
    await stopPorts([PORT])
  },
}
