// FastAPI: bench/apps/fastapi in a Python 3.13 virtualenv made by uv, served by uvicorn with one worker per core
// (uvloop and httptools, from uvicorn[standard]).
import { randomBytes } from 'node:crypto'
import { cpSync, rmSync } from 'node:fs'
import { cpus } from 'node:os'
import { join } from 'node:path'
import { run, startServer, stopPorts } from '../process.mjs'

const PORT = 8703
const dir = (ctx) => join(ctx.work, 'fastapi')

export default {
  name: 'fastapi',
  ports: [PORT],
  processes: 'all',
  databases: ['pg'],
  async setup(ctx) {
    rmSync(dir(ctx), { recursive: true, force: true })
    cpSync(join(ctx.root, 'bench/apps/fastapi'), dir(ctx), { recursive: true })
    run('uv', ['venv', '--python', '3.13', join(dir(ctx), '.venv')])
    run('uv', ['pip', 'install', '--python', join(dir(ctx), '.venv/bin/python'), '-r', join(dir(ctx), 'requirements.txt')])
  },
  async start(ctx) {
    const args = ['main:app', '--host', '127.0.0.1', '--port', String(PORT), '--workers', String(cpus().length), '--no-access-log', '--log-level', 'warning']
    startServer(join(dir(ctx), '.venv/bin/uvicorn'), args, {
      cwd: dir(ctx),
      env: { DATABASE_URL: ctx.pgUrl.replace(/^postgres(ql)?:/, 'postgresql+asyncpg:'), SESSION_SECRET: randomBytes(32).toString('hex') },
      log: join(dir(ctx), 'server.log'),
    })
  },
  async stop() {
    await stopPorts([PORT])
  },
}
