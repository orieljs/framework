import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadEnvironment } from '@orieljs/config'
import { afterEach, expect, test } from 'vitest'

const keys = ['X_APP_NAME', 'X_FROM_NAME', 'X_GREETING', 'X_LITERAL', 'X_UNKNOWN', 'X_URL', 'X_HOST', 'X_LATER', 'X_EARLY']
const dirs: string[] = []
afterEach(() => {
  for (const key of keys) delete process.env[key]
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function load(env: string): void {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-env-'))
  dirs.push(dir)
  writeFileSync(join(dir, '.env'), env)
  loadEnvironment(dir)
}

test('${NAME} in unquoted and double-quoted values is replaced by an earlier variable (phpdotenv)', () => {
  load('X_APP_NAME=Oriel\nX_FROM_NAME="${X_APP_NAME}"\nX_GREETING=Hello ${X_APP_NAME}!\nX_HOST=localhost\nX_URL=http://${X_HOST}:8000\n')
  expect([process.env.X_FROM_NAME, process.env.X_GREETING, process.env.X_URL]).toEqual(['Oriel', 'Hello Oriel!', 'http://localhost:8000'])
})

test('single-quoted values stay literal, and an unknown or later variable is left as written', () => {
  load("X_APP_NAME=Oriel\nX_LITERAL='${X_APP_NAME}'\nX_UNKNOWN=${X_NOPE}\nX_EARLY=${X_LATER}\nX_LATER=late\n")
  expect([process.env.X_LITERAL, process.env.X_UNKNOWN, process.env.X_EARLY]).toEqual(['${X_APP_NAME}', '${X_NOPE}', '${X_LATER}'])
})

test('a variable already set in the environment wins, and is what ${NAME} expands to', () => {
  process.env.X_APP_NAME = 'From Shell'
  load('X_APP_NAME=Oriel\nX_FROM_NAME="${X_APP_NAME}"\n')
  expect([process.env.X_APP_NAME, process.env.X_FROM_NAME]).toEqual(['From Shell', 'From Shell'])
})
