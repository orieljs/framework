import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CommandContext, ConsoleKernel } from '@orieljs/contracts'
import { Model, ModelRegistry, registerModelTypesCommand, TypeGenerator } from '@orieljs/database'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { Article } from './fixtures/types-app/app/Models/Article'
import { describeEachDriver } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

const app = join(import.meta.dirname, 'fixtures/types-app')
const committed = join(app, 'types/models.d.ts')

class TypesFlag extends Model {
  protected override table = 'types_flags'
  override timestamps = false
  protected override casts = { expires: 'timestamp' } as const
}

describeEachDriver('model:types generation', (driver, config) => {
  let t: TestDatabase

  test('a tinyint(1) column without a cast takes a boolean write, a timestamp cast a Date; reads keep their types', async () => {
    await t.schema.dropIfExists('types_flags')
    await t.schema.create('types_flags', (table) => {
      table.id()
      table.boolean('is_admin').default(false)
      table.timestamp('expires').nullable()
    })
    try {
      const registry = new ModelRegistry()
      registry.register(TypesFlag, join(app, 'app/Models/TypesFlag.ts'))
      const generated = await new TypeGenerator({ outputFile: committed, importSource: '@orieljs/database' }).generate(registry.all())
      expect(generated).toContain('      expires: number | null\n')
      if (driver === 'pgsql') {
        expect(generated).toContain('      is_admin: boolean\n')
        expect(generated).toContain('    $writes?: {\n      expires: Date\n    }\n')
      } else {
        expect(generated).toContain('      is_admin: number\n')
        expect(generated).toContain('    $writes?: {\n      is_admin: boolean\n      expires: Date\n    }\n')
      }
    } finally {
      await t.schema.dropIfExists('types_flags')
    }
  })

  beforeAll(async () => {
    t = useDatabase(driver, config())
    await t.schema.dropIfExists('types_articles')
    await t.schema.create('types_articles', (table) => {
      table.id()
      table.string('title')
      table.text('body').nullable()
      table.string('status').default('draft')
      table.timestamp('published_at').nullable()
      table.json('meta').nullable()
      table.integer('votes').default(0)
      table.decimal('price', 8, 2).default(0)
      table.boolean('is_featured').default(false)
      table.timestamps()
    })
    await t.schema.dropIfExists('types_books')
    await t.schema.dropIfExists('types_authors')
    await t.schema.create('types_authors', (table) => {
      table.id()
      table.string('name')
      table.string('email')
    })
    await t.schema.create('types_books', (table) => {
      table.id()
      table.unsignedBigInteger('author_id')
      table.unsignedBigInteger('co_author_id').nullable()
      table.string('title')
      table.integer('pages').default(0)
    })
    await t.schema.dropIfExists('types_comments')
    await t.schema.create('types_comments', (table) => {
      table.id()
      table.unsignedBigInteger('article_id')
      table.text('body')
      table.timestamps()
    })
  })
  afterAll(async () => {
    await t.schema.dropIfExists('types_comments')
    await t.schema.dropIfExists('types_books')
    await t.schema.dropIfExists('types_authors')
    await t.schema.dropIfExists('types_articles')
    await t.close()
  })

  test('discovers app/Models and generates the committed types/models.d.ts (which model-types.test-d.ts checks)', async () => {
    const registry = new ModelRegistry()
    const found = await registry.discover(join(app, 'app/Models'))
    expect(found.map((entry) => entry.name)).toEqual(['Article', 'Author', 'Book', 'Comment'])
    expect(registry.resolve('article')).toBe(Article)
    const generated = await new TypeGenerator({ outputFile: committed, importSource: '@orieljs/database' }).generate(registry.all())
    expect(generated).toBe(readFileSync(committed, 'utf8'))
  })

  test("TypeGenerator writes a model's appends and visible list, and every hidden name", async () => {
    const registry = new ModelRegistry()
    await registry.discover(join(app, 'app/Models'))
    const generated = await new TypeGenerator({ outputFile: committed, importSource: '@orieljs/database' }).generate(registry.all())
    expect(generated).toContain("    $appends?: 'label'\n")
    expect(generated).toContain("    $visible?: 'id' | 'name' | 'books'\n")
    expect(generated).toContain("    $hidden?: 'author_id'\n")
    expect(generated).toContain("    $accessors?: 'pages'\n")
  })

  test('write() creates the directory and the file', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'oriel-types-'))
    try {
      const registry = new ModelRegistry()
      registry.register(Article, join(app, 'app/Models/Article.ts'))
      const file = await new TypeGenerator({ outputFile: join(directory, 'types/models.d.ts') }).write(registry.all())
      const text = await readFile(file, 'utf8')
      expect(text).toContain("import type { ScopeStatic } from '@orieljs/framework'")
      expect(text).toMatch(/declare module '\.\.\/.+\/app\/Models\/Article' \{/)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test('the model:types command writes <base>/types/models.d.ts', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'oriel-types-'))
    const handlers = new Map<string, (this: CommandContext) => unknown>()
    const kernel = {
      command: (signature: string, handler: (this: CommandContext) => unknown) => {
        handlers.set(signature, handler)
        return { purpose: () => undefined }
      },
    }
    const registry = new ModelRegistry()
    registry.register(Article, join(app, 'app/Models/Article.ts'))
    registerModelTypesCommand(kernel as unknown as ConsoleKernel, {
      app: { basePath: (path = '') => join(directory, path), databasePath: (path = '') => join(directory, 'database', path), isProduction: () => false },
      manager: () => t.db,
      models: async () => registry,
    })
    const lines: string[] = []
    try {
      const code = await handlers.get('model:types')!.call({ info: (line: string) => lines.push(line) } as unknown as CommandContext)
      expect(code).toBe(0)
      expect(lines).toEqual([`Model types written to ${join('types', 'models.d.ts')}.`])
      expect(await readFile(join(directory, 'types/models.d.ts'), 'utf8')).toContain('interface Article {')
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
