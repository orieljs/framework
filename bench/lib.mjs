// The benchmark's pure parts (bench/run.mjs drives them): reading wrk's report, keeping the median run, refusing a
// run that errored, the content each route must answer before it is measured, and Oriel's numbers against the
// targets: on PostgreSQL, Laravel's and Next.js's requests per second and 75% of FastAPI's on every core, Next.js's on
// one process; on SQLite, Laravel's; for new visitors on /page, Laravel's.

/** wrk's numbers from the JSON line bench/wrk-report.lua prints after wrk's own summary. */
export function parseWrk(stdout) {
  const line = stdout.split('\n').findLast((text) => text.startsWith('{'))
  if (line === undefined) throw new Error('No report line in wrk output: run it with -s bench/wrk-report.lua.')
  const report = JSON.parse(line)
  const errors = Object.values(report.errors).reduce((sum, count) => sum + count, 0)
  return {
    rps: report.requests / (report.duration_us / 1e6),
    p50: report.p50_us / 1000,
    p99: report.p99_us / 1000,
    requests: report.requests,
    errors,
    errorKinds: report.errors,
  }
}

/**
 * The stacks to set up again before measuring: every stack for `--setup`, the named ones for `--setup=oriel,next`,
 * none without it. A name that isn't measured is refused, so a misspelt one can't leave an old build in the numbers.
 */
export function setupStacks(option, stacks) {
  if (option === undefined || option === false) return []
  if (option === true) return [...stacks]
  const names = String(option).split(',').filter(Boolean)
  for (const name of names) {
    if (!stacks.includes(name)) throw new Error(`--setup names ${name}, which isn't measured: ${stacks.join(', ')}.`)
  }
  return stacks.filter((stack) => names.includes(stack))
}

/** The run with the middle requests per second (the lower middle of an even count). */
export function medianRun(runs) {
  const sorted = [...runs].sort((a, b) => a.rps - b.rps)
  return sorted[Math.floor((sorted.length - 1) / 2)]
}

/** A run that errored doesn't count: a 500 or a refused connection answers fast. */
export function verdict(run) {
  if (run.errors === 0) return { ok: true }
  const kinds = Object.entries(run.errorKinds ?? {}).filter(([, count]) => count > 0)
  const detail = kinds.length > 0 ? kinds.map(([kind, count]) => `${kind} ${count}`).join(', ') : 'connect, read, write, timeout or status >= 400'
  return { ok: false, reason: `${run.errors} errors (${detail})` }
}

const json = (body) => {
  try {
    return JSON.parse(body)
  } catch {
    return undefined
  }
}

/** What the route must answer before it is measured; undefined when it does, else why not. */
export function check(route, body, contentType, visits) {
  const type = contentType.split(';')[0].trim()
  const wantType = (expected) => (type === expected ? undefined : `${route}: content type ${type}, expected ${expected}`)
  switch (route) {
    case '/plaintext':
      return wantType('text/plain') ?? (body === 'Hello, World!' ? undefined : `${route}: body ${JSON.stringify(body.slice(0, 80))}`)
    case '/json': {
      const value = json(body)
      const ok = value !== undefined && Object.keys(value).length === 1 && value.message === 'Hello, World!'
      return wantType('application/json') ?? (ok ? undefined : `${route}: body ${JSON.stringify(body.slice(0, 80))}`)
    }
    case '/db': {
      const row = json(body)
      const ok = Number.isInteger(row?.id) && row.name === `Item ${row.id}` && row.price === (row.id * 7) % 1000
      return wantType('application/json') ?? (ok ? undefined : `${route}: not an items row: ${body.slice(0, 80)}`)
    }
    case '/rows': {
      const items = body.match(/<li[\s>]/g)?.length ?? 0
      const ok = items === 20 && /\bItem 1\b/.test(body) && /\bItem 20\b/.test(body)
      return wantType('text/html') ?? (ok ? undefined : `${route}: ${items} list items, expected 20 (Item 1 to Item 20)`)
    }
    case '/page': {
      const shown = /Visits: (\d+)/.exec(body)?.[1]
      return wantType('text/html') ?? (Number(shown) === visits ? undefined : `${route}: shows Visits: ${shown}, expected Visits: ${visits}`)
    }
    default:
      return `${route}: no check for this route`
  }
}

/** A missing route answers the production 404: no stack trace in it. */
export function checkNotFound(status, body) {
  if (status !== 404) return `GET /missing: status ${status}, expected 404`
  if (/\n\s+at \S/.test(body)) return 'GET /missing: the 404 shows a stack trace (debug or development mode is on)'
  return undefined
}

const sameCase = (a, b) => a.db === b.db && a.route === b.route && a.visitor === b.visitor && a.session === b.session

/** Oriel's numbers against each target the design names for that database, route and kind of visitor. */
export function targets(results) {
  const rows = []
  const orielResults = results.filter((result) => result.stack === 'oriel')
  // Oriel on Node and Oriel on Bun are cases of their own; the other stacks have one runtime each.
  const sameOriel = (a, b) => sameCase(a, b) && a.runtime === b.runtime
  const cases = orielResults.filter((result, i) => orielResults.findIndex((other) => sameOriel(other, result)) === i)
  for (const kase of cases) {
    const ours = orielResults.filter((result) => sameOriel(result, kase))
    const one = ours.find((result) => result.processes === 'one')
    const every = ours.find((result) => result.processes === 'all') ?? one
    const theirs = (stack) => results.find((result) => result.stack === stack && sameCase(result, kase))
    const push = (target, mine, other, factor = 1) => {
      if (mine === undefined || other === undefined) return
      const needed = Math.round(other.run.rps * factor)
      const oriel = Math.round(mine.run.rps)
      rows.push({
        db: kase.db,
        route: kase.route,
        visitor: kase.visitor,
        ...(kase.session ? { session: kase.session } : {}),
        ...(kase.runtime ? { runtime: kase.runtime } : {}),
        target,
        oriel,
        theirs: Math.round(other.run.rps),
        needed,
        met: oriel >= needed,
        ...(mine.processes === 'one' && !target.endsWith('(one process)') ? { oneProcessOnly: true } : {}),
      })
    }
    const onlyLaravel = kase.db === 'sqlite' || kase.visitor === 'new'
    push('laravel', every, theirs('laravel'))
    if (!onlyLaravel) {
      push('next', every, theirs('next'))
      push('fastapi × 0.75', every, theirs('fastapi'), 0.75)
      push('next (one process)', one, theirs('next'))
    } else if (kase.db === 'sqlite') {
      push('laravel (one process)', one, theirs('laravel'))
    }
  }
  return rows
}

/** The visitor column: the kind of visitor, and the session store when it isn't the default. */
const visitorCell = (r) => [r.visitor, r.session && `${r.session} session`].filter(Boolean).join(', ')

/** What sets Oriel's number in a target row apart: one process only, or a runtime other than Node. */
const orielCell = (r) => {
  const notes = [r.oneProcessOnly && 'one process', r.runtime].filter(Boolean).join(', ')
  return notes ? `${r.oriel} (${notes})` : String(r.oriel)
}

/** The baseline's markdown: every result, then every target row. */
export function table(results, rows) {
  const lines = [
    '| Database | Route | Visitor | Stack | Processes | Runtime | Requests/s | p50 ms | p99 ms |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...results.map(
      (r) =>
        `| ${r.db} | ${r.route} | ${visitorCell(r)} | ${r.stack} | ${r.processes} | ${r.runtime ?? ''} | ${Math.round(r.run.rps)} | ${r.run.p50.toFixed(1)} | ${r.run.p99.toFixed(1)} |`,
    ),
    '',
    '| Database | Route | Visitor | Target | Oriel | Theirs | Needed | Met |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (r) =>
        `| ${r.db} | ${r.route} | ${visitorCell(r)} | ${r.target} | ${orielCell(r)} | ${r.theirs} | ${r.needed} | ${r.met ? 'yes' : 'no'} |`,
    ),
  ]
  return `${lines.join('\n')}\n`
}
