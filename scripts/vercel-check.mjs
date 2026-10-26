#!/usr/bin/env node
// Checks `oriel vercel:build` end to end on a real kit app, as Vercel would run it: packs the workspace, makes a kit
// app with scripts/kit.mjs, builds its assets, writes .vercel/output, makes the function read-only (Vercel's
// filesystem is), sets Vercel's environment variables, then serves the output the way Vercel routes it (a static
// file when one matches, else the function) and requests a few pages.
// Usage: node scripts/vercel-check.mjs [--kit=live] [--work=<dir>] [--no-pack]
import { execFileSync } from 'node:child_process'
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = join(import.meta.dirname, '..')
const options = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, ...value] = arg.replace(/^--/, '').split('=')
    return [key, value.length > 0 ? value.join('=') : 'true']
  }),
)
const kit = options.kit ?? 'live'
const work = resolve(root, options.work ?? '.vercel-check')
const app = join(work, kit)
const run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: 'inherit' })

if (!options['no-pack']) run('node', [join(root, 'scripts/pack-local.mjs')], root)
if (existsSync(app)) writable(app, true)
rmSync(app, { recursive: true, force: true })
mkdirSync(work, { recursive: true })
run('node', [join(root, 'scripts/kit.mjs'), kit, app], root)
// A page Vercel's CDN may keep, as docs/deployment.md shows it: cache.headers, without the middleware that set cookies.
appendFileSync(
  join(app, kit === 'api' ? 'routes/api.ts' : 'routes/web.ts'),
  `
import { StartSession as CheckStartSession, VerifyCsrfToken as CheckVerifyCsrfToken } from '@orieljs/framework'
Route.get('/cached', () => 'the same for everyone').middleware('cache.headers:public;s_maxage=60').withoutMiddleware(CheckStartSession, CheckVerifyCsrfToken)
`,
)
if (existsSync(join(app, 'vite.config.ts'))) run('pnpm', ['run', 'build'], app)
run('node', ['oriel', 'vercel:build'], app)

const output = join(app, '.vercel/output')
const fn = join(output, 'functions/index.func')
writable(fn, false)

// Vercel's environment variables, as docs/deployment.md lists them: the app's key from its .env (which the build left
// out of the function), production settings, and a database outside the function (a copy of the app's SQLite file,
// standing in for Postgres). LOG_CHANNEL stays unset: the launcher sends the logs to stderr.
const key = /^APP_KEY=(.*)$/m.exec(readFileSync(join(app, '.env'), 'utf8'))?.[1]
const database = join(work, `${kit}.sqlite`)
if (existsSync(join(app, 'database/database.sqlite'))) copyFileSync(join(app, 'database/database.sqlite'), database)
Object.assign(process.env, {
  APP_KEY: key,
  APP_ENV: 'production',
  APP_DEBUG: 'false',
  APP_URL: 'http://localhost',
  DB_CONNECTION: 'sqlite',
  DB_DATABASE: database,
  SESSION_DRIVER: 'database',
  CACHE_STORE: 'database',
  QUEUE_CONNECTION: 'sync',
})
process.chdir(fn)
const { default: handler } = await import(pathToFileURL(join(fn, 'index.mjs')).href)
const types = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.ico': 'image/x-icon' }
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
  const file = join(output, 'static', path)
  if (path !== '/' && existsSync(file) && statSync(file).isFile()) {
    res.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream')
    res.end(readFileSync(file))
    return
  }
  // Vercel's proxy ends TLS and sets these itself.
  req.rawHeaders.push('x-forwarded-proto', 'https', 'x-forwarded-host', 'localhost', 'x-forwarded-for', '203.0.113.7')
  void handler(req, res)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const base = `http://127.0.0.1:${server.address().port}`

const manifest = JSON.parse(readFileSync(join(output, 'static/build/manifest.json'), 'utf8'))
const css = Object.values(manifest).find((entry) => entry.file.endsWith('.css'))?.file
const cached = kit === 'api' ? '/api/cached' : '/cached'
const pages = ['/', '/up', ...(css ? [`/build/${css}`] : []), ...(kit === 'api' ? [] : ['/register']), cached]
let failed = 0
for (const page of pages) {
  const response = await fetch(base + page)
  const body = await response.text()
  const problem =
    response.status !== 200
      ? body.slice(0, 2000)
      : /(src|href)="http:\/\/[^"]*\/build\//.test(body)
        ? 'links its assets over http behind an https proxy'
        : page === cached && (response.headers.get('cache-control') !== 'public, s-maxage=60' || response.headers.has('set-cookie'))
        ? `cache-control: ${response.headers.get('cache-control')}, set-cookie: ${response.headers.get('set-cookie')}`
        : undefined
  if (problem !== undefined) failed++
  console.log(`${problem === undefined ? 'ok  ' : 'FAIL'} ${response.status} ${page}${problem === undefined ? '' : `\n${problem}`}`)
}
server.close()
writable(fn, true)
process.exit(failed === 0 ? 0 : 1)

/** Adds or takes away the write bits under a folder, keeping the others: Vercel's files keep their execute bits. */
function writable(dir, on) {
  const paths = readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => !entry.isSymbolicLink())
    .map((entry) => join(entry.parentPath, entry.name))
  for (const path of on ? [dir, ...paths] : [...paths.reverse(), dir]) {
    const mode = statSync(path).mode & 0o777
    chmodSync(path, on ? mode | 0o200 : mode & ~0o222)
  }
}
