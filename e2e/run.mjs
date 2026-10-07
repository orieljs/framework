#!/usr/bin/env node
// The starter-kit matrix (pnpm e2e). For each kit: generate the app with the packed create-oriel-app (which installs
// it, sets the key, migrates and builds), run its typecheck and its own tests, reset the database, serve it (and its
// SSR server), wait for /up, run the kit's Playwright project, and stop the servers by listening PID.
//
//   pnpm e2e [--kit=react,vue] [--runtime=node|bun] [--pm=pnpm|npm|bun] [--jobs=1|2] [--packs=<dir>] [--work=<dir>]
//
// --packs uses tarballs packed earlier (CI); otherwise scripts/pack-local.mjs builds and packs the workspace.
// --work is where the apps go (default .e2e-work). Ports come from e2e/kits.json.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const root = join(import.meta.dirname, '..')
const kits = JSON.parse(readFileSync(join(import.meta.dirname, 'kits.json'), 'utf8'))
const options = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, ...value] = arg.replace(/^--/, '').split('=')
    return [key, value.length > 0 ? value.join('=') : 'true']
  }),
)
const names = options.kit ? options.kit.split(',') : Object.keys(kits)
const runtime = options.runtime ?? 'node'
const pm = options.pm ?? 'pnpm'
const jobs = Number(options.jobs ?? 1)
const work = resolve(root, options.work ?? '.e2e-work')

const fail = (message) => {
  console.error(`pnpm e2e: ${message}`)
  process.exit(1)
}
for (const name of names) if (!kits[name]) fail(`unknown kit "${name}" (kits: ${Object.keys(kits).join(', ')}).`)
if (!['node', 'bun'].includes(runtime)) fail('--runtime is node or bun.')
if (!['pnpm', 'npm', 'bun', 'yarn'].includes(pm)) fail('--pm is pnpm, npm, bun or yarn.')
if (!(jobs >= 1 && jobs <= 4)) fail('--jobs is 1 to 4.')

// 1. The packs: built and packed here, or given (CI downloads them).
const packs = options.packs ? resolve(root, options.packs) : join(root, '.oriel-packs')
if (!options.packs) execFileSync('node', [join(root, 'scripts/pack-local.mjs')], { cwd: root, stdio: 'inherit' })
const installerTarball = existsSync(packs) ? readdirSync(packs).find((file) => /^create-oriel-app-.+\.tgz$/.test(file)) : undefined
if (!installerTarball) fail(`no create-oriel-app tarball in ${packs}.`)
mkdirSync(work, { recursive: true })
const installerDir = join(work, '.installer')
rmSync(installerDir, { recursive: true, force: true })
mkdirSync(installerDir)
execFileSync('tar', ['-xzf', join(packs, installerTarball), '-C', installerDir])
const installer = join(installerDir, 'package/dist/index.js')

/** `<pm> run <script> <args>`: npm needs `--` before the script's own arguments. */
const runScript = (script, ...args) => [pm, ['run', script, ...(pm === 'npm' && args.length > 0 ? ['--', ...args] : args)]]

/** Runs a command with its output prefixed by the kit's name; rejects on failure. */
function exec(name, dir, [command, args], env = process.env) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] })
    const prefix = (chunk) => chunk.toString().replace(/^(?=.)/gm, `[${name}] `)
    child.stdout.on('data', (chunk) => process.stdout.write(prefix(chunk)))
    child.stderr.on('data', (chunk) => process.stderr.write(prefix(chunk)))
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 ? resolvePromise() : reject(new Error(`${command} ${args.join(' ')} exited with ${code}`))))
  })
}

/** Stops whatever listens on these ports (never pkill: other servers on this machine are not ours). */
function stop(ports) {
  const flags = ports.flatMap((port) => ['-i', `tcp:${port}`])
  execFileSync('sh', ['-c', `lsof -t -sTCP:LISTEN ${flags.join(' ')} | xargs kill 2>/dev/null; true`])
}

/**
 * The distinct versions of a package found anywhere under the app's node_modules (more than one @inertiajs/core means
 * two routers). The first pattern is the top-level node_modules/<name>, where npm and bun hoist it.
 */
function installedVersions(dir, name) {
  const paths = ['(', '-path', `node_modules/${name}/package.json`, '-o', '-path', `*/node_modules/${name}/package.json`, ')']
  const out = execFileSync('find', ['-L', 'node_modules', ...paths], { cwd: dir, encoding: 'utf8' })
  return [...new Set(out.split('\n').filter(Boolean).map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')).version))].sort()
}

async function runKit(name) {
  const kit = kits[name]
  const dir = join(work, name)
  const ports = [kit.port, ...(kit.ssrPort ? [kit.ssrPort] : [])]
  const started = Date.now()
  let step = 'generate'
  const log = (message) => console.log(`[${name}] ${message} (${Math.round((Date.now() - started) / 1000)} s)`)
  const oriel = (...args) => [runtime, ['oriel', ...args]]
  const servers = []
  let spawnFailure
  try {
    stop(ports)
    rmSync(dir, { recursive: true, force: true })
    // 2. Generate, install, key:generate, migrate and build: the installer, run the way users run it.
    await exec(name, work, ['node', [installer, name, kit.flag, `--pm=${pm}`, '--install', '--no-git']], { ...process.env, CI: '1', ORIEL_PACKAGES_DIR: packs })
    log('generated')
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    if (manifest.dependencies?.['@orieljs/inertia-client']) {
      step = 'one @inertiajs/core'
      const versions = installedVersions(dir, '@inertiajs/core')
      if (versions.length !== 1) throw new Error(`expected one @inertiajs/core, found ${versions.join(', ') || 'none'}`)
    }
    // 3. The app's own checks.
    step = 'typecheck'
    await exec(name, dir, runScript('typecheck'))
    step = 'tests'
    await exec(name, dir, runScript(runtime === 'bun' ? 'test:bun' : 'test', '--maxWorkers=2'))
    log('typecheck and tests passed')
    // 4.–6. A fresh database, the servers, /up.
    step = 'serve'
    await exec(name, dir, oriel('migrate:fresh', '--force'))
    const env = {
      ...process.env,
      APP_URL: `http://127.0.0.1:${kit.port}`,
      MAIL_MAILER: 'log',
      MAIL_LOG_CHANNEL: 'mail',
      ...(kit.ssrPort ? { INERTIA_SSR_URL: `http://127.0.0.1:${kit.ssrPort}`, INERTIA_SSR_PORT: String(kit.ssrPort) } : {}),
    }
    const logs = join(dir, 'storage/logs')
    const start = ([command, args], file) => {
      const out = openSync(join(logs, file), 'a')
      const child = spawn(command, args, { cwd: dir, env, stdio: ['ignore', out, out] })
      child.on('error', (error) => {
        spawnFailure = `${command} ${args.join(' ')} could not start: ${error.message}`
      })
      servers.push(child)
    }
    start(oriel('serve', `--port=${kit.port}`), 'serve.log')
    if (kit.ssrPort) start(oriel('inertia:start-ssr', ...(runtime === 'bun' ? ['--runtime=bun'] : [])), 'ssr.log')
    let up = false
    for (let i = 0; i < 120 && !up && !spawnFailure; i++) {
      up = (await fetch(`http://127.0.0.1:${kit.port}/up`).catch(() => undefined))?.ok === true
      if (!up) await sleep(500)
    }
    if (spawnFailure) throw new Error(spawnFailure)
    if (!up) throw new Error(`no answer on http://127.0.0.1:${kit.port}/up after 60 s (see ${join(logs, 'serve.log')})`)
    log('serving')
    // 7. The kit's Playwright project.
    step = 'playwright'
    const playwright = join(root, 'node_modules/.bin/playwright')
    await exec(name, import.meta.dirname, [playwright, ['test', `--project=${name}`, `--output=test-results/${name}`]], {
      ...process.env,
      ORIEL_E2E_WORK: work,
      ORIEL_E2E_KIT: name,
    })
    log('passed')
    return { name, ok: true, seconds: Math.round((Date.now() - started) / 1000) }
  } catch (error) {
    log(`FAILED at ${step}: ${error.message}`)
    return { name, ok: false, step, seconds: Math.round((Date.now() - started) / 1000) }
  } finally {
    // 8. Stop the servers: the processes started here, then whatever still listens on their ports.
    for (const server of servers) server.kill()
    stop(ports)
  }
}

const queue = [...names]
const results = []
await Promise.all(
  Array.from({ length: Math.min(jobs, queue.length) }, async () => {
    while (queue.length > 0) results.push(await runKit(queue.shift()))
  }),
)
console.log(`\nKits on ${runtime} with ${pm}:`)
for (const r of results) console.log(`  ${r.ok ? 'pass' : 'FAIL'}  ${r.name.padEnd(8)} ${String(r.seconds).padStart(4)} s${r.ok ? '' : `  (${r.step})`}`)
process.exit(results.every((r) => r.ok) ? 0 : 1)
