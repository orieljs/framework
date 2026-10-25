#!/usr/bin/env node
// The extension's integration suite, in the VS Code installed on this Mac (nothing is downloaded; ORIELJS_VSCODE
// points at another binary). It builds the suite, makes copies of fixture-app with an installed framework's package.json
// and docs, then runs the suite twice in a fresh profile: two apps in one trusted workspace, then one app in a
// restricted window. Run `pnpm --filter orieljs test:integration` (it builds the extension first). With
// ORIELJS_REAL_APP set to an app made by create-oriel-app (installed, with app/Live/Posts.tsx), a third run checks the
// features on that app and its real `oriel ide:info`; the run writes probe files into it.
import { runTests } from '@vscode/test-electron'
import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'tsup'

const extension = join(import.meta.dirname, '..')
const repository = join(extension, '../../..')
const executable = process.env.ORIELJS_VSCODE ?? '/Applications/Visual Studio Code.app/Contents/MacOS/Code'
if (!existsSync(executable)) {
  console.error(`No VS Code at ${executable}: set ORIELJS_VSCODE to its binary.`)
  process.exit(1)
}

// A short folder: VS Code's IPC socket lives in the profile, and a socket's path can't be longer than 103 characters.
const work = mkdtempSync(join(process.platform === 'win32' ? tmpdir() : '/tmp', 'orieljs-'))
const info = JSON.parse(readFileSync(join(repository, 'tests/VSCode/fixtures/info.json'), 'utf8'))

/** A copy of fixture-app whose oriel answers ide:info with `ideInfo`, and whose installed framework ships the docs. */
function app(name, ideInfo) {
  const dir = join(work, name)
  cpSync(join(import.meta.dirname, 'fixture-app'), dir, { recursive: true })
  writeFileSync(join(dir, 'ide-info.json'), `${JSON.stringify({ ...ideInfo, oriel: { ...ideInfo.oriel, basePath: dir } })}\n`)
  const framework = join(dir, 'node_modules/@orieljs/framework')
  mkdirSync(join(framework, 'docs'), { recursive: true })
  writeFileSync(join(framework, 'package.json'), `${JSON.stringify({ name: '@orieljs/framework', version: ideInfo.oriel.version })}\n`)
  for (const file of ['validation.md', 'navigation.json']) cpSync(join(repository, 'docs', file), join(framework, 'docs', file))
  return dir
}

const a = app('a', info)
const b = app('b', { ...info, rules: [...info.rules, 'only_in_b'], views: [...info.views, { name: 'only-in-b', file: 'resources/views/welcome.tsx' }] })
const restricted = app('restricted', info)
const workspace = join(work, 'apps.code-workspace')
writeFileSync(workspace, `${JSON.stringify({ folders: [{ path: a }, { path: b }] }, null, 2)}\n`)

/** A profile of its own, so the suite never sees the user's settings, extensions or trusted folders. */
function profile(name, settings) {
  const dir = join(work, name)
  mkdirSync(join(dir, 'User'), { recursive: true })
  writeFileSync(join(dir, 'User/settings.json'), `${JSON.stringify(settings, null, 2)}\n`)
  return [`--user-data-dir=${dir}`, `--extensions-dir=${join(work, 'extensions')}`, '--disable-extensions', '--skip-welcome', '--skip-release-notes', '--disable-telemetry', '--disable-gpu']
}

/** Runs VS Code with these arguments, its output shown, and fails when the suite does. */
function launch(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'inherit', 'inherit'] })
    child.on('error', reject)
    child.on('exit', (code, signal) => (code === 0 ? resolve() : reject(new Error(`The restricted run failed (${signal ?? `exit code ${code}`}).`))))
  })
}

let failed = false
try {
  await build({
    config: false,
    entry: { suite: join(import.meta.dirname, 'suite.ts') },
    format: ['cjs'],
    outDir: join(work, 'suite'),
    outExtension: () => ({ js: '.cjs' }),
    platform: 'node',
    target: 'node20',
    external: ['vscode'],
    silent: true,
  })
  const real = process.env.ORIELJS_REAL_APP
  const env = (suite) => ({ ORIELJS_SUITE: suite, ORIELJS_APPS: JSON.stringify({ a, b, restricted, real }) })
  console.log('Trusted: two apps in one workspace')
  await runTests({
    vscodeExecutablePath: executable,
    extensionDevelopmentPath: extension,
    extensionTestsPath: join(work, 'suite/suite.cjs'),
    extensionTestsEnv: env('trusted'),
    launchArgs: [workspace, ...profile('trusted-profile', {})],
  })
  // runTests() always trusts the workspace (--disable-workspace-trust), so the restricted window is launched as it
  // launches one, without that flag, in a profile where trust is on and never asked for.
  console.log('Restricted: one app, not trusted')
  await launch(
    [
      restricted,
      ...profile('restricted-profile', { 'security.workspace.trust.enabled': true, 'security.workspace.trust.startupPrompt': 'never' }),
      '--no-sandbox',
      '--disable-gpu-sandbox',
      '--disable-updates',
      '--no-cached-data',
      `--extensionTestsPath=${join(work, 'suite/suite.cjs')}`,
      `--extensionDevelopmentPath=${extension}`,
    ],
    env('restricted'),
  )
  if (real) {
    console.log(`A real app: ${real}`)
    await runTests({
      vscodeExecutablePath: executable,
      extensionDevelopmentPath: extension,
      extensionTestsPath: join(work, 'suite/suite.cjs'),
      extensionTestsEnv: env('real'),
      launchArgs: [real, ...profile('real-profile', {})],
    })
  }
} catch (error) {
  failed = true
  console.error(error instanceof Error ? error.message : error)
} finally {
  if (!process.env.ORIELJS_KEEP) rmSync(work, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
