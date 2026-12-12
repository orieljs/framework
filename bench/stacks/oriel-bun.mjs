// Oriel on Bun: oriel.mjs's app, database and setup, served as docs/deployment.md says for Bun, `bun public/index.ts`
// (Bun.serve(), one process). Its results carry `runtime: 'bun'`.
import { join } from 'node:path'
import { run, startServer } from '../process.mjs'
import oriel, { dir, env } from './oriel.mjs'

export default {
  ...oriel,
  runtime: 'bun',
  async start(ctx) {
    run('node', ['oriel', 'migrate', '--force'], { cwd: dir(ctx), env: env(ctx) })
    startServer('bun', ['public/index.ts'], { cwd: dir(ctx), env: env(ctx), log: join(dir(ctx), 'storage/logs/bench-server.log') })
  },
}
