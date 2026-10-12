import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ClosureCommand, CommandContext, ConsoleKernel } from '@orieljs/contracts'
import { ModelRegistry, registerMigrationCommands, type DatabaseCommandContext } from '@orieljs/database'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { Article } from './fixtures/types-app/app/Models/Article'
import { useDatabase, type TestDatabase } from './support/models'

type Handler = (this: CommandContext) => number | void | Promise<number | void>

/** Records the closure commands and runs one with the options given, collecting what it prints. */
class RecordingKernel {
  readonly commands = new Map<string, Handler>()
  output: string[] = []

  command(signature: string, handler: Handler): ClosureCommand {
    this.commands.set(signature.split(' ')[0]!, handler)
    return { purpose: () => undefined } as unknown as ClosureCommand
  }

  async run(name: string, options: Record<string, unknown> = {}): Promise<number | void> {
    const command = {
      option: (key: string) => options[key],
      argument: () => undefined,
      info: (line: string) => this.output.push(line),
      line: (line: string) => this.output.push(line),
      error: (line: string) => this.output.push(`ERROR ${line}`),
    }
    return this.commands.get(name)!.call(command as unknown as CommandContext)
  }
}

const migrations = join(import.meta.dirname, 'fixtures/app/database')

let t: TestDatabase
let base: string
let kernel: RecordingKernel
let production = false

beforeAll(() => {
  t = useDatabase('sqlite', { driver: 'sqlite', database: ':memory:' })
})
afterAll(() => t.close())
beforeEach(async () => {
  await t.schema.dropAllTables()
  base = mkdtempSync(join(tmpdir(), 'oriel-migrate-types-'))
  mkdirSync(join(base, 'types'))
  production = false
  kernel = new RecordingKernel()
  const registry = new ModelRegistry()
  registry.register(Article, join(import.meta.dirname, 'fixtures/types-app/app/Models/Article.ts'))
  const context: DatabaseCommandContext = {
    app: {
      basePath: (path = '') => join(base, path),
      databasePath: (path = '') => join(migrations, path),
      isProduction: () => production,
    },
    manager: () => t.db,
    models: async () => registry,
  }
  registerMigrationCommands(kernel as unknown as ConsoleKernel, context)
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

const typesFile = () => join(base, 'types/models.d.ts')
const written = `Model types written to ${join('types', 'models.d.ts')}.`

describe('the migrate commands regenerate types/models.d.ts, as migrate always has', () => {
  test.each(['migrate', 'migrate:fresh', 'migrate:refresh'])('%s writes the model types', async (name) => {
    await kernel.run('migrate')
    rmSync(typesFile(), { force: true })
    kernel.output = []

    expect(await kernel.run(name)).toBe(0)
    expect(existsSync(typesFile())).toBe(true)
    expect(kernel.output).toContain(written)
  })

  test('not in production (with --force), and not for an app without a types/ directory', async () => {
    production = true
    expect(await kernel.run('migrate:fresh', { force: true })).toBe(0)
    expect(existsSync(typesFile())).toBe(false)

    production = false
    rmSync(join(base, 'types'), { recursive: true })
    expect(await kernel.run('migrate:fresh')).toBe(0)
    expect(existsSync(join(base, 'types'))).toBe(false)
    expect(kernel.output).not.toContain(written)
  })
})
