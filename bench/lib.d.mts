/** One wrk run: requests per second, latency in milliseconds, and every error wrk counted. */
export interface Run {
  rps: number
  p50: number
  p99: number
  requests: number
  errors: number
  /** wrk's counts: connect, read, write, status (answers >= 400) and timeout. */
  errorKinds?: Record<'connect' | 'read' | 'write' | 'status' | 'timeout', number>
}

export type Database = 'pg' | 'sqlite'

/** One measurement: a stack, a database, a route and, for /page, the kind of visitor and the session store. */
export interface Result {
  stack: string
  db: Database
  route: string
  visitor?: 'returning' | 'new'
  /** Set when run with --session=cookie (Oriel and Laravel on their cookie session driver); absent for the default. */
  session?: 'cookie'
  processes: 'one' | 'all'
  /** Set for Oriel on Bun; absent on Node and for the other stacks. */
  runtime?: 'bun'
  run: Run
}

/** Oriel against one target. `oneProcessOnly`: an every-core target met (or not) by Oriel's single process. */
export interface Row {
  db: Database
  route: string
  visitor?: 'returning' | 'new'
  session?: 'cookie'
  runtime?: 'bun'
  target: string
  oriel: number
  theirs: number
  needed: number
  met: boolean
  oneProcessOnly?: true
}

export function parseWrk(stdout: string): Run
export function setupStacks(option: string | boolean | undefined, stacks: string[]): string[]
export function medianRun(runs: Run[]): Run
export function verdict(run: Run): { ok: true } | { ok: false; reason: string }
export function check(route: string, body: string, contentType: string, visits?: number): string | undefined
export function checkNotFound(status: number, body: string): string | undefined
export function targets(results: Result[]): Row[]
export function table(results: Result[], rows: Row[]): string
