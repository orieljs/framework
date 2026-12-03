// Oriel on every core: oriel.mjs's app, database and setup, served as docs/deployment.md's "Every core" says,
// `node oriel serve --workers=auto` (BENCH_ORIEL_WORKERS sets another count). Its results count as Oriel's, on all
// processes.
import { join } from 'node:path'
import { run, startServer } from '../process.mjs'
import oriel, { dir, env } from './oriel.mjs'

export default {
  ...oriel,
  processes: 'all',
  async start(ctx) {
    run('node', ['oriel', 'migrate', '--force'], { cwd: dir(ctx), env: env(ctx) })
    startServer('node', ['oriel', 'serve', `--workers=${process.env.BENCH_ORIEL_WORKERS ?? 'auto'}`], {
      cwd: dir(ctx),
      env: env(ctx),
      log: join(dir(ctx), 'storage/logs/bench-server.log'),
    })
  },
}
