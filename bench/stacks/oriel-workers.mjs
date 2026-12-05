// Oriel on every core: oriel.mjs's app, database and setup, served as docs/deployment.md's "Every core" says,
// `node oriel serve --workers=auto` (BENCH_ORIEL_WORKERS sets another count). Its results count as Oriel's, on all
// processes.
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { run, startServer } from '../process.mjs'
import oriel, { dir, env } from './oriel.mjs'

const workers = process.env.BENCH_ORIEL_WORKERS ?? 'auto'
// Each worker has its own pool: 80 connections in all keeps PostgreSQL's 100 in reach (docs/deployment.md, Every core).
const poolMax = String(Math.max(2, Math.floor(80 / (workers === 'auto' ? availableParallelism() : Number(workers)))))

export default {
  ...oriel,
  processes: 'all',
  async start(ctx) {
    run('node', ['oriel', 'migrate', '--force'], { cwd: dir(ctx), env: env(ctx) })
    startServer('node', ['oriel', 'serve', `--workers=${workers}`], {
      cwd: dir(ctx),
      env: { ...env(ctx), DB_POOL_MAX: poolMax },
      log: join(dir(ctx), 'storage/logs/bench-server.log'),
    })
  },
}
