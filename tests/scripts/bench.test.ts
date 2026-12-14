import { describe, expect, test } from 'vitest'
import { check, checkNotFound, medianRun, parseWrk, type Result, type Run, setupStacks, table, targets, verdict } from '../../bench/lib.mjs'

// The benchmark's pure parts: reading wrk's report, keeping the median run, refusing runs that errored, the content
// each route must answer before it is measured, and Oriel's numbers against the targets.

const run = (rps: number, errors = 0): Run => ({ rps, p50: 1, p99: 2, requests: rps * 15, errors })

describe('parseWrk', () => {
  test("reads the JSON line bench/wrk-report.lua prints after wrk's own summary", () => {
    const stdout = [
      'Running 15s test @ http://127.0.0.1:8701/json',
      '  8 threads and 64 connections',
      'Requests/sec:  12000.00',
      '{"requests":180000,"duration_us":15000000,"p50_us":4500,"p99_us":12250,"errors":{"connect":0,"read":1,"write":0,"status":2,"timeout":0}}',
    ].join('\n')
    expect(parseWrk(stdout)).toEqual({
      rps: 12000,
      p50: 4.5,
      p99: 12.25,
      requests: 180000,
      errors: 3,
      errorKinds: { connect: 0, read: 1, write: 0, status: 2, timeout: 0 },
    })
  })

  test('throws when the report line is missing', () => {
    expect(() => parseWrk('Requests/sec:  12000.00\n')).toThrow(/report/)
  })
})

test('medianRun keeps the run with the middle requests per second', () => {
  expect(medianRun([run(900), run(1100), run(1000)]).rps).toBe(1000)
})

describe('verdict', () => {
  test('accepts a run without errors', () => {
    expect(verdict(run(1000))).toEqual({ ok: true })
  })

  test('refuses a run with any error, such as a 500', () => {
    expect(verdict(run(1000, 1))).toEqual({ ok: false, reason: '1 errors (connect, read, write, timeout or status >= 400)' })
    expect(verdict({ ...run(1000, 3), errorKinds: { connect: 0, read: 0, write: 0, status: 2, timeout: 1 } })).toEqual({
      ok: false,
      reason: '3 errors (status 2, timeout 1)',
    })
  })
})

describe('check', () => {
  test('/plaintext answers "Hello, World!" as text', () => {
    expect(check('/plaintext', 'Hello, World!', 'text/plain; charset=utf-8')).toBeUndefined()
    expect(check('/plaintext', 'Hello', 'text/plain')).toMatch(/body/)
    expect(check('/plaintext', 'Hello, World!', 'text/html')).toMatch(/content type/)
  })

  test('/json answers the message as JSON', () => {
    expect(check('/json', '{"message":"Hello, World!"}', 'application/json')).toBeUndefined()
    expect(check('/json', '{"message":"Hello"}', 'application/json')).toMatch(/body/)
  })

  test("/db answers a row whose name and price follow from its id", () => {
    expect(check('/db', '{"id":1,"name":"Item 1","price":7}', 'application/json')).toBeUndefined()
    expect(check('/db', '{"id":143,"name":"Item 143","price":1}', 'application/json; charset=utf-8')).toBeUndefined()
    expect(check('/db', '{"id":1,"name":"Item 2","price":7}', 'application/json')).toMatch(/row/)
  })

  test('/rows answers an HTML list of the first 20 rows', () => {
    const items = (n: number) => Array.from({ length: n }, (_, i) => `<li>Item ${i + 1}</li>`).join('')
    expect(check('/rows', `<ul>${items(20)}</ul>`, 'text/html; charset=utf-8')).toBeUndefined()
    expect(check('/rows', `<ul>${items(19)}</ul>`, 'text/html')).toMatch(/20/)
  })

  test("/page shows the visit count the session should hold", () => {
    expect(check('/page', '<p>Visits: 2</p>', 'text/html', 2)).toBeUndefined()
    expect(check('/page', '<p>Visits: 1</p>', 'text/html', 2)).toMatch(/Visits: 2/)
  })
})

test('checkNotFound wants a 404 without a stack trace', () => {
  expect(checkNotFound(404, '<h1>Not Found</h1>')).toBeUndefined()
  expect(checkNotFound(200, 'Hello')).toMatch(/404/)
  expect(checkNotFound(404, 'Error: missing\n    at Router.dispatch (file:///app/router.js:1:1)')).toMatch(/stack/)
})

describe('targets', () => {
  const pg = (stack: string, rps: number, processes: 'one' | 'all' = 'all'): Result => ({ stack, db: 'pg', route: '/json', processes, run: run(rps) })

  test("Oriel on every core against Laravel's and Next.js's numbers, and 75% of FastAPI's", () => {
    const rows = targets([pg('oriel', 900), pg('laravel', 1000), pg('next', 800, 'one'), pg('fastapi', 1100)])
    const row = (target: string) => rows.find((r) => r.target === target)!
    expect(row('laravel')).toMatchObject({ db: 'pg', route: '/json', oriel: 900, needed: 1000, met: false })
    expect(row('next')).toMatchObject({ needed: 800, met: true })
    expect(row('fastapi × 0.75')).toMatchObject({ needed: 825, met: true })
  })

  test("Oriel's one process against Next.js, and its every-core rows marked when it has only one process", () => {
    const rows = targets([pg('oriel', 700, 'one'), pg('laravel', 1000), pg('next', 800, 'one')])
    expect(rows.find((r) => r.target === 'next (one process)')).toMatchObject({ oriel: 700, needed: 800, met: false })
    expect(rows.find((r) => r.target === 'laravel')).toMatchObject({ oriel: 700, oneProcessOnly: true })
  })

  test('on SQLite and for new visitors, Laravel is the only target', () => {
    const sqlite: Result[] = [
      { stack: 'oriel', db: 'sqlite', route: '/db', processes: 'one', run: run(500) },
      { stack: 'laravel', db: 'sqlite', route: '/db', processes: 'all', run: run(400) },
    ]
    expect(targets(sqlite).map((r) => r.target)).toEqual(['laravel', 'laravel (one process)'])
    const fresh: Result[] = [
      { stack: 'oriel', db: 'pg', route: '/page', visitor: 'new', processes: 'one', run: run(300) },
      { stack: 'laravel', db: 'pg', route: '/page', visitor: 'new', processes: 'all', run: run(350) },
      { stack: 'fastapi', db: 'pg', route: '/page', visitor: 'new', processes: 'all', run: run(5000) },
    ]
    expect(targets(fresh).map((r) => r.target)).toEqual(['laravel'])
  })

  test("Oriel's results on Node and on Bun get their own rows, each against the same other stacks", () => {
    const results: Result[] = [pg('oriel', 900), { ...pg('oriel', 1200, 'one'), runtime: 'bun' }, pg('laravel', 1000)]
    expect(targets(results)).toMatchObject([
      { target: 'laravel', oriel: 900, theirs: 1000, met: false },
      { target: 'laravel', oriel: 1200, theirs: 1000, met: true, runtime: 'bun', oneProcessOnly: true },
    ])
    expect(targets(results)[0]).not.toHaveProperty('runtime')

    const markdown = table(results, targets(results))
    expect(markdown).toContain('| Processes | Runtime | Requests/s |')
    expect(markdown).toContain('| oriel | one | bun | 1200 |')
    expect(markdown).toContain('| oriel | all |  | 900 |')
    expect(markdown).toContain('| laravel | 1200 (one process, bun) | 1000 |')
  })

  test('a cookie-session result is measured only against results of the same session', () => {
    const page = (stack: string, rps: number, session?: 'cookie'): Result => ({
      stack,
      db: 'pg',
      route: '/page',
      visitor: 'returning',
      ...(session ? { session } : {}),
      processes: 'all',
      run: run(rps),
    })
    const rows = targets([page('oriel', 1000), page('fastapi', 2000), page('oriel', 9000, 'cookie'), page('fastapi', 10000, 'cookie')])
    const fastapi = rows.filter((r) => r.target === 'fastapi × 0.75')
    expect(fastapi).toHaveLength(2)
    expect(fastapi.find((r) => r.session === 'cookie')).toMatchObject({ oriel: 9000, needed: 7500, met: true })
    expect(fastapi.find((r) => r.session === undefined)).toMatchObject({ oriel: 1000, needed: 1500, met: false })
  })
})

test('table names the session of a cookie-session result', () => {
  const results: Result[] = [
    { stack: 'oriel', db: 'pg', route: '/page', visitor: 'returning', session: 'cookie', processes: 'one', run: run(900) },
    { stack: 'laravel', db: 'pg', route: '/page', visitor: 'returning', session: 'cookie', processes: 'all', run: run(1000) },
  ]
  const markdown = table(results, targets(results))
  expect(markdown).toContain('| pg | /page | returning, cookie session | oriel | one |  | 900 |')
  expect(markdown).toContain('| pg | /page | returning, cookie session | laravel | 900 (one process) | 1000 | 1000 | no |')
})

test('table lists every result and every target row', () => {
  const results: Result[] = [
    { stack: 'oriel', db: 'pg', route: '/json', processes: 'one', run: run(900) },
    { stack: 'laravel', db: 'pg', route: '/json', processes: 'all', run: run(1000) },
  ]
  const markdown = table(results, targets(results))
  expect(markdown).toContain('| pg | /json |  | oriel | one |  | 900 |')
  expect(markdown).toContain('| pg | /json |  | laravel | 900 (one process) | 1000 | 1000 | no |')
})

test('setupStacks: --setup is every stack, --setup=oriel only Oriel, nothing without it', () => {
  const stacks = ['oriel', 'laravel', 'fastapi', 'next']
  expect(setupStacks(true, stacks)).toEqual(stacks)
  expect(setupStacks('oriel', stacks)).toEqual(['oriel'])
  expect(setupStacks('oriel,next', stacks)).toEqual(['oriel', 'next'])
  expect(setupStacks(undefined, stacks)).toEqual([])
  // A misspelt name would leave the stack's old build measured: refused.
  expect(() => setupStacks('orel', stacks)).toThrow('--setup names orel, which isn\'t measured: oriel, laravel, fastapi, next.')
})
