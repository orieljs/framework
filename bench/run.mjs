#!/usr/bin/env node
// Measures Oriel against Laravel, FastAPI and Next.js on the same five routes (bench/README.md).
//
//   BENCH_PG_URL=postgres://user:pass@127.0.0.1:5432/postgres node bench/run.mjs
//     [--stacks=oriel,laravel,fastapi,next] [--db=pg|sqlite|both] [--routes=/plaintext,/json,/db,/page,/rows]
//     [--duration=15] [--runs=3] [--warmup=5] [--connections=64] [--threads=8] [--timeout=10] [--setup[=<stacks>]]
//     [--out=<dir>]
//
// For each stack and database: setup (with --setup, or --setup=<stacks> naming it, or when .bench-work/<stack> is
// missing), seed, start, check every route's content, then per route a warm-up and the runs through wrk, keeping the
// median; then stop. /page is measured for a returning visitor (the cookies of one request sent on every request) and
// a new one (no cookie).
// Writes <out>/results.json and <out>/results.md (default .bench-work/results).
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { cpus, release, totalmem } from 'node:os'
import { join, resolve } from 'node:path'
import { check, checkNotFound, medianRun, parseWrk, setupStacks, table, targets, verdict } from './lib.mjs'
import { assertFree, waitFor } from './process.mjs'
import { databaseUrl, seed } from './seed.mjs'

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

const stackNames = String(options.stacks ?? 'oriel,laravel,fastapi,next').split(',')
const databases = options.db === undefined || options.db === 'both' ? ['pg', 'sqlite'] : [String(options.db)]
const routes = String(options.routes ?? '/plaintext,/json,/db,/page,/rows').split(',')
let toSetUp
try {
  toSetUp = new Set(setupStacks(options.setup, stackNames))
} catch (error) {
  fail(error.message)
}
const duration = Number(options.duration ?? 15)
const runs = Number(options.runs ?? 3)
const warmup = Number(options.warmup ?? 5)
const connections = Number(options.connections ?? 64)
const threads = Math.min(Number(options.threads ?? 8), connections)
// A slow answer is measured, not counted as an error, up to this many seconds (wrk's own default is 2).
const timeout = Number(options.timeout ?? 10)
const work = join(root, '.bench-work')
const out = resolve(root, String(options.out ?? '.bench-work/results'))
const pgUrl = process.env.BENCH_PG_URL
if (databases.some((db) => !['pg', 'sqlite'].includes(db))) fail('--db is pg, sqlite or both.')
if (databases.includes('pg') && !pgUrl) fail('BENCH_PG_URL is needed for --db=pg: a PostgreSQL URL, on the command line only.')

/** `name=value; name=value` from a response's Set-Cookie headers. */
const cookies = (response) => response.headers.getSetCookie().map((header) => header.split(';')[0]).join('; ')

/** Every route's content, the production 404, and a returning visitor's session; throws on the first that's wrong. */
async function checkStack(base) {
  const fail = (reason) => {
    throw new Error(reason)
  }
  for (const route of routes.filter((r) => r !== '/page')) {
    const response = await fetch(`${base}${route}`)
    const reason = check(route, await response.text(), response.headers.get('content-type') ?? '')
    if (!response.ok || reason) fail(reason ?? `${route}: status ${response.status}`)
  }
  const one = await fetch(`${base}/db?id=1`)
  const row = await one.json()
  if (JSON.stringify([row.id, row.name, row.price]) !== '[1,"Item 1",7]') fail(`/db?id=1: ${JSON.stringify(row)}`)
  if (routes.includes('/page')) {
    const first = await fetch(`${base}/page`)
    const firstReason = check('/page', await first.text(), first.headers.get('content-type') ?? '', 1)
    if (firstReason) fail(firstReason)
    const second = await fetch(`${base}/page`, { headers: { cookie: cookies(first) } })
    const secondReason = check('/page', await second.text(), second.headers.get('content-type') ?? '', 2)
    if (secondReason) fail(`${secondReason} (the returning visitor's cookie didn't keep the session)`)
  }
  const missing = await fetch(`${base}/missing-${Date.now()}`)
  const missingReason = checkNotFound(missing.status, await missing.text())
  if (missingReason) fail(missingReason)
}

/** One wrk run against `url`. */
function wrk(url, seconds, cookie) {
  const args = [`-t${threads}`, `-c${connections}`, `-d${seconds}s`, `--timeout`, `${timeout}s`, '--latency', '-s', join(root, 'bench/wrk-report.lua')]
  if (cookie) args.push('-H', `Cookie: ${cookie}`)
  return parseWrk(execFileSync('wrk', [...args, url], { encoding: 'utf8' }))
}

/** The warm-up, then `runs` runs; the median run, refused when it errored. */
async function measure(base, route, visitor) {
  let cookie
  if (visitor === 'returning') cookie = cookies(await fetch(`${base}${route}`))
  const url = `${base}${route}`
  wrk(url, warmup, cookie)
  const all = []
  for (let i = 0; i < runs; i++) all.push(wrk(url, duration, cookie))
  const run = medianRun(all)
  const result = verdict(run)
  return { run, all, ...(result.ok ? {} : { failed: result.reason }) }
}

const machine = {
  cpu: cpus()[0]?.model,
  threads: cpus().length,
  memoryGb: Math.round(totalmem() / 2 ** 30),
  os: `darwin ${release()}`,
  node: process.versions.node,
  // wrk --version prints its version and exits 1.
  wrk: (({ stdout, stderr }) => `${stdout}${stderr}`.split('\n')[0])(spawnSync('wrk', ['--version'], { encoding: 'utf8' })),
}
const results = []
const failures = []
const setUp = new Set()

for (const name of stackNames) {
  const stack = (await import(`./stacks/${name}.mjs`)).default
  // The module's name keys its app folder, its setup, its database and its results: oriel-workers is Oriel's app, on
  // every core.
  const key = stack.name
  for (const db of databases.filter((d) => stack.databases.includes(d))) {
    const ctx = { root, work, db, pgUrl: db === 'pg' ? databaseUrl(pgUrl, `bench_${key}`) : undefined }
    if (!setUp.has(key) && (toSetUp.has(name) || toSetUp.has(key) || !existsSync(join(work, key)))) {
      console.log(`[${name}] setup`)
      await stack.setup(ctx)
    }
    setUp.add(key)
    console.log(`[${name}] ${db}: seed`)
    seed(db === 'pg' ? { pgUrl, database: `bench_${key}` } : { sqlite: stack.sqliteFile(ctx) })
    assertFree(stack.ports)
    console.log(`[${name}] ${db}: start`)
    await stack.start(ctx)
    const base = `http://127.0.0.1:${stack.ports[0]}`
    try {
      await waitFor(`${base}/plaintext`)
      await checkStack(base)
      for (const route of routes) {
        for (const visitor of route === '/page' ? ['returning', 'new'] : [undefined]) {
          const { run, all, failed } = await measure(base, route, visitor)
          const label = `${route}${visitor ? ` (${visitor})` : ''}`
          console.log(`[${name}] ${db} ${label}: ${Math.round(run.rps)} req/s, p50 ${run.p50.toFixed(1)} ms, p99 ${run.p99.toFixed(1)} ms${failed ? `, FAILED: ${failed}` : ''}`)
          results.push({ stack: key, db, route, ...(visitor ? { visitor } : {}), processes: stack.processes, run, runs: all, ...(failed ? { failed } : {}) })
          if (failed) failures.push(`${name} ${db} ${label}: ${failed}`)
        }
      }
    } catch (error) {
      failures.push(`${name} ${db}: ${error.message}`)
      console.error(`[${name}] ${db}: ${error.message}`)
    } finally {
      await stack.stop(ctx)
    }
  }
}

mkdirSync(out, { recursive: true })
const counted = results.filter((result) => !result.failed)
writeFileSync(join(out, 'results.json'), `${JSON.stringify({ date: new Date().toISOString(), machine, options: { duration, runs, warmup, connections, threads, timeout }, results, failures }, null, 2)}\n`)
writeFileSync(join(out, 'results.md'), table(counted, targets(counted)))
console.log(`\nWrote ${join(out, 'results.md')}`)
if (failures.length > 0) fail(`\n${failures.length} failed:\n${failures.join('\n')}`)
