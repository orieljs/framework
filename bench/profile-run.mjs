#!/usr/bin/env node
// CPU profiles of Oriel under load, one per database and route (bench/README.md, "Profiling").
//
//   BENCH_PG_URL=postgres://user:pass@127.0.0.1:5432/postgres node bench/profile-run.mjs
//     [--setup] [--db=pg|sqlite|both] [--routes=/plaintext,/json,/db,/page,/rows] [--session=database|cookie] [--out=<dir>]
//
// For each database: seed, then per route: start Oriel with --cpu-prof into a fresh folder, a 3 s warm-up and one
// 15 s wrk run, stop (SIGTERM: the server exits cleanly and writes its profile), keep the largest profile (the
// server's; `oriel migrate` writes a small one too) as <db>-<route>.cpuprofile, and its summary from bench/profile.mjs
// in <out>/summaries.md (default .bench-work/profiles). /page is profiled for a returning visitor; --session=cookie runs
// Oriel on its cookie session driver (as bench/run.mjs does).
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { waitFor } from './process.mjs'
import { databaseUrl, seed } from './seed.mjs'
import stack from './stacks/oriel.mjs'

const root = join(import.meta.dirname, '..')
const options = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, ...value] = arg.replace(/^--/, '').split('=')
    return [key, value.length > 0 ? value.join('=') : true]
  }),
)
const fail = (message) => {
  console.error(message)
  process.exit(1)
}

const databases = options.db === undefined || options.db === 'both' ? ['pg', 'sqlite'] : [String(options.db)]
const routes = String(options.routes ?? '/plaintext,/json,/db,/page,/rows').split(',')
const work = join(root, '.bench-work')
const out = resolve(root, String(options.out ?? '.bench-work/profiles'))
const pgUrl = process.env.BENCH_PG_URL
if (databases.some((db) => !['pg', 'sqlite'].includes(db))) fail('--db is pg, sqlite or both.')
if (databases.includes('pg') && !pgUrl) fail('BENCH_PG_URL is needed for --db=pg: a PostgreSQL URL, on the command line only.')

const base = `http://127.0.0.1:${stack.ports[0]}`
const cookies = (response) => response.headers.getSetCookie().map((header) => header.split(';')[0]).join('; ')
const wrk = (url, seconds, cookie) =>
  execFileSync(
    'wrk',
    ['-t8', '-c64', `-d${seconds}s`, '--timeout', '10s', '--latency', '-s', join(root, 'bench/wrk-report.lua'), ...(cookie ? ['-H', `Cookie: ${cookie}`] : []), url],
    { encoding: 'utf8' },
  )

mkdirSync(out, { recursive: true })
const summaries = []
let setUp = false
for (const db of databases) {
  const ctx = { root, work, db, session: String(options.session ?? 'database'), pgUrl: db === 'pg' ? databaseUrl(pgUrl, 'bench_oriel') : undefined }
  if (!setUp && options.setup) {
    console.log('[oriel] setup')
    await stack.setup(ctx)
  }
  setUp = true
  seed(db === 'pg' ? { pgUrl, database: 'bench_oriel' } : { sqlite: stack.sqliteFile(ctx) })
  for (const route of routes) {
    const name = `${db}-${route.replace(/^\//, '')}`
    const dir = join(out, `raw-${name}`)
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    process.env.NODE_OPTIONS = `--cpu-prof --cpu-prof-dir=${dir}`
    await stack.start(ctx)
    delete process.env.NODE_OPTIONS
    try {
      await waitFor(`${base}/plaintext`)
      const cookie = route === '/page' ? cookies(await fetch(`${base}/page`)) : undefined
      wrk(`${base}${route}`, 3, cookie)
      const report = wrk(`${base}${route}`, 15, cookie)
        .split('\n')
        .findLast((line) => line.startsWith('{'))
      console.log(`[profile] ${db} ${route}: ${report}`)
    } finally {
      await stack.stop(ctx)
    }
    const files = readdirSync(dir).filter((file) => file.endsWith('.cpuprofile'))
    const largest = files.sort((a, b) => statSync(join(dir, b)).size - statSync(join(dir, a)).size)[0]
    if (!largest) fail(`No profile in ${dir}.`)
    const target = join(out, `${name}.cpuprofile`)
    renameSync(join(dir, largest), target)
    rmSync(dir, { recursive: true, force: true })
    const summary = execFileSync('node', [join(root, 'bench/profile.mjs'), target], { encoding: 'utf8' })
    summaries.push(`## ${db} ${route}${route === '/page' ? ` (returning visitor${ctx.session === 'cookie' ? ', cookie session' : ''})` : ''}\n\n\`\`\`\n${summary.trim()}\n\`\`\`\n`)
  }
}
writeFileSync(join(out, 'summaries.md'), summaries.join('\n'))
console.log(`Wrote ${join(out, 'summaries.md')}`)
