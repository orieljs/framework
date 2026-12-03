// Starting and stopping the stacks' servers. Servers are stopped by the ports they listen on (never pkill: other
// servers on this machine are not ours), as e2e/run.mjs does.
import { execFileSync, spawn } from 'node:child_process'
import { createWriteStream, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const lsof = (ports) => ports.flatMap((port) => ['-i', `tcp:${port}`])

/** The PIDs listening on any of these ports. */
export function listeners(ports) {
  const out = execFileSync('sh', ['-c', `lsof -t -sTCP:LISTEN ${lsof(ports).join(' ')}; true`], { encoding: 'utf8' })
  return out.split('\n').filter(Boolean)
}

/** Throws when something already listens on one of the ports: an old server would answer instead of ours. */
export function assertFree(ports) {
  const pids = listeners(ports)
  if (pids.length > 0) throw new Error(`Ports ${ports.join(', ')} are in use (PIDs ${pids.join(', ')}): stop that server first.`)
}

/** Stops whatever listens on these ports, then waits up to 15 s for them to close. */
export async function stopPorts(ports) {
  const pids = listeners(ports)
  if (pids.length > 0) execFileSync('kill', pids)
  for (let i = 0; i < 60 && listeners(ports).length > 0; i++) await sleep(250)
  if (listeners(ports).length > 0) throw new Error(`Ports ${ports.join(', ')} still in use after stopping.`)
}

/** Starts a server in the background, its output appended to `log`. */
export function startServer(command, args, { cwd, env, log }) {
  mkdirSync(dirname(log), { recursive: true })
  const out = createWriteStream(log, { flags: 'a' })
  const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
  child.stdout.pipe(out)
  child.stderr.pipe(out)
  return child
}

/** Runs a setup command in the foreground, failing with its output. */
export function run(command, args, { cwd, env } = {}) {
  execFileSync(command, args, { cwd, env: { ...process.env, ...env }, stdio: 'inherit' })
}

/** Waits until `url` answers 200, up to `seconds`. */
export async function waitFor(url, seconds = 60) {
  const until = Date.now() + seconds * 1000
  while (Date.now() < until) {
    try {
      const response = await fetch(url)
      await response.arrayBuffer()
      if (response.ok) return
    } catch {}
    await sleep(250)
  }
  throw new Error(`${url} didn't answer 200 within ${seconds} s.`)
}
