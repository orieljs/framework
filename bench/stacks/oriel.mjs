// Oriel: the skeleton composed against this repository's packs, with bench/apps/oriel copied over, run as
// docs/deployment.md runs it in production: `node --import tsx public/index.ts`.
import { cpSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { run, startServer, stopPorts } from '../process.mjs'

export const PORT = 8701
export const dir = (ctx) => join(ctx.work, 'oriel')
export const env = (ctx) => ({
  PORT: String(PORT),
  HOST: '127.0.0.1',
  APP_ENV: 'production',
  APP_DEBUG: 'false',
  LOG_LEVEL: 'error',
  ...(ctx.db === 'pg' ? { DB_CONNECTION: 'pgsql', DB_URL: ctx.pgUrl } : { DB_CONNECTION: 'sqlite' }),
  // --session=cookie: the session in an encrypted cookie, as FastAPI and Next.js keep theirs.
  ...(ctx.session === 'cookie' ? { SESSION_DRIVER: 'cookie' } : {}),
})

export default {
  name: 'oriel',
  ports: [PORT],
  processes: 'one',
  databases: ['pg', 'sqlite'],
  sqliteFile: (ctx) => join(dir(ctx), 'database/database.sqlite'),
  async setup(ctx) {
    rmSync(dir(ctx), { recursive: true, force: true })
    run('node', ['scripts/pack-local.mjs'], { cwd: ctx.root })
    run('node', ['scripts/kit.mjs', 'base', dir(ctx)], { cwd: ctx.root })
    cpSync(join(ctx.root, 'bench/apps/oriel'), dir(ctx), { recursive: true })
    // PostgreSQL needs the pg package, as the database docs say.
    run('pnpm', ['add', 'pg'], { cwd: dir(ctx) })
  },
  async start(ctx) {
    run('node', ['oriel', 'migrate', '--force'], { cwd: dir(ctx), env: env(ctx) })
    startServer('node', ['--import', 'tsx', 'public/index.ts'], { cwd: dir(ctx), env: env(ctx), log: join(dir(ctx), 'storage/logs/bench-server.log') })
  },
  async stop() {
    await stopPorts([PORT])
  },
}
