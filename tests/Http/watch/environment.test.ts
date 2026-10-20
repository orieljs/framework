import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { BUN_ENV_FILES, serverEnvironment } from '../../../src/Oriel/Http/watch/environment'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  delete process.env.ORIEL_WATCH_SET_LATER
})

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-watch-env-'))
  dirs.push(dir)
  for (const [name, contents] of Object.entries(files)) writeFileSync(join(dir, name), contents)
  return dir
}

describe('serverEnvironment', () => {
  test('on Node it is the environment this process started with: a variable set since then is left out', () => {
    process.env.ORIEL_WATCH_SET_LATER = 'from .env'
    const env = serverEnvironment({ bun: false })
    expect(env.ORIEL_WATCH_SET_LATER).toBeUndefined()
    expect(env.PATH).toBe(process.env.PATH)
  })

  test('on Node the env files in the working directory change nothing', () => {
    const cwd = folder({ '.env': 'APP_NAME=Blog\n' })
    expect(serverEnvironment({ launched: { APP_NAME: 'Blog', PATH: '/bin' }, bun: false, cwd })).toEqual({ APP_NAME: 'Blog', PATH: '/bin' })
  })

  test('on Bun a variable with the value of a file Bun loads is left out, so the new process reads the file again', () => {
    const cwd = folder({
      '.env': 'APP_NAME=Blog\nMAIL_FROM_NAME="${APP_NAME}"\nGREETING=hello $APP_NAME\nAPP_ENV=local\nQUOTED=\'${APP_NAME}\'\n',
      '.env.local': 'DB_DATABASE=local.sqlite\n',
      '.env.development': 'LOG_LEVEL=debug\n',
      '.env.development.local': 'X=1\n',
      '.env.example': 'SECRET=shh\n',
    })
    const launched = {
      PATH: '/bin',
      APP_NAME: 'Blog',
      MAIL_FROM_NAME: 'Blog',
      GREETING: 'hello Blog',
      APP_ENV: 'local',
      QUOTED: '${APP_NAME}',
      DB_DATABASE: 'local.sqlite',
      LOG_LEVEL: 'debug',
      X: '1',
      SECRET: 'shh',
    }
    expect(serverEnvironment({ launched, bun: true, cwd })).toEqual({ PATH: '/bin', SECRET: 'shh' })
  })

  test('on Bun a variable set to another value than the file has (in the shell) stays', () => {
    const cwd = folder({ '.env': 'APP_DEBUG=true\nDB_CONNECTION=sqlite\n', '.env.production': 'APP_DEBUG=false\n' })
    expect(serverEnvironment({ launched: { APP_DEBUG: 'yes', DB_CONNECTION: 'pgsql' }, bun: true, cwd })).toEqual({ APP_DEBUG: 'yes', DB_CONNECTION: 'pgsql' })
  })

  test('on Bun an env file that cannot be read or parsed is skipped', () => {
    const cwd = folder({ '.env': 'A=1\n' })
    writeFileSync(join(cwd, '.env.local'), Buffer.from([0xff, 0xfe, 0x00]))
    expect(serverEnvironment({ launched: { A: '1', B: '2' }, bun: true, cwd })).toEqual({ B: '2' })
  })

  test('on a Bun without util.parseEnv the env files are not read: the environment is the one this process started with', () => {
    const cwd = folder({ '.env': 'APP_NAME=Blog\n' })
    expect(serverEnvironment({ launched: { APP_NAME: 'Blog', PATH: '/bin' }, bun: true, cwd, parseEnv: undefined })).toEqual({ APP_NAME: 'Blog', PATH: '/bin' })
  })

  test("Bun's files, for every NODE_ENV", () => {
    expect(BUN_ENV_FILES).toEqual(['.env', '.env.development', '.env.production', '.env.test', '.env.local', '.env.development.local', '.env.production.local', '.env.test.local'])
  })

  test('returns a copy', () => {
    const launched = { A: '1' }
    const env = serverEnvironment({ launched, bun: false })
    env.A = '2'
    expect(launched.A).toBe('1')
  })
})
