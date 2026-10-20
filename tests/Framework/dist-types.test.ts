import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'

const framework = new URL('../../src/Oriel/Framework/', import.meta.url)

/**
 * Type-checks `source` as an app would, against the built declarations (dist/*.d.ts), and returns the errors.
 * `declarations` are the app's own declaration files (`types/validation.d.ts`), by path.
 */
function typecheckAgainstDist(source: string, declarations: Record<string, string> = {}): string[] {
  // Inside tests/ so the repository's typescript and @types/node resolve; the .tmp-app- prefix is gitignored.
  const dir = mkdtempSync(join(fileURLToPath(new URL('./', import.meta.url)), '.tmp-app-types-'))
  try {
    mkdirSync(join(dir, 'node_modules/@orieljs'), { recursive: true })
    symlinkSync(fileURLToPath(framework), join(dir, 'node_modules/@orieljs/framework'), 'dir')
    const file = join(dir, 'app.ts')
    writeFileSync(file, source)
    const files = Object.entries(declarations).map(([path, contents]) => {
      mkdirSync(join(dir, dirname(path)), { recursive: true })
      writeFileSync(join(dir, path), contents)
      return join(dir, path)
    })
    const program = ts.createProgram([...files, file], {
      target: ts.ScriptTarget.ES2023,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      types: ['node'],
    })
    return ts.getPreEmitDiagnostics(program).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// The compiler run takes a few seconds alone, and several times that on a busy machine.
describe.skipIf(!existsSync(new URL('dist/index.d.ts', framework)))('built framework declarations', { timeout: 60_000 }, () => {
  test('Mail, Queue, Bus, Event and Storage are typed as their managers, with fake()', () => {
    const errors = typecheckAgainstDist(
      [
        "import { Bus, Event, Mail, Queue, Storage } from '@orieljs/framework'",
        "import type { BusDispatcher, EventDispatcher, FilesystemManager, Mailable, MailManager, QueueManager, SentMessage } from '@orieljs/framework/contracts'",
        'export const managers: [MailManager, QueueManager, BusDispatcher, EventDispatcher, FilesystemManager] = [Mail, Queue, Bus, Event, Storage]',
        "export const calls = [Mail.to('ada@example.com'), Queue.connection('sync'), Bus.chain([]), Event.hasListeners('x'), Storage.disk('public').path('a.txt')]",
        'export const sendNow = (mailable: Mailable): Promise<SentMessage | undefined> => Mail.sendNow(mailable)',
        'export const fakes = [Mail.fake().assertNothingSent(), Queue.fake().assertNothingPushed(), Bus.fake().assertNothingDispatched(), Event.fake().assertNothingDispatched(), Storage.fake().assertMissing("a.txt")]',
        '// @ts-expect-error not a method of the mail manager (proves the facade is not `any`)',
        'Mail.notAMethod()',
        '',
      ].join('\n'),
    )
    expect(errors).toEqual([])
  })

  test('queries return the exported EloquentCollection, a subclass of the exported Collection: one declaration', () => {
    const errors = typecheckAgainstDist(
      [
        "import { Collection, EloquentCollection, Model, collect } from '@orieljs/framework'",
        'class Post extends Model {}',
        'export async function rows(): Promise<Collection<Post>> {',
        '  const models: EloquentCollection<Post> = await Post.query().get()',
        '  let rows: Collection<Post> = models',
        '  rows = new Collection<Post>()',
        '  rows = collect<Post>([])',
        '  return rows',
        '}',
        '',
      ].join('\n'),
    )
    expect(errors).toEqual([])
  })

  test("an app's types/validation.d.ts types its own rule, with or without an import of the contracts", () => {
    const app = [
      "import { FormRequest, request } from '@orieljs/framework'",
      'class TagRequest extends FormRequest {',
      "  rules() { return { name: 'required|slug' } as const }",
      '}',
      'export async function store() {',
      '  const tag = await TagRequest.validate()',
      "  const inline = await request().validate({ slug: 'slug' })",
      '  const name: string = tag.name',
      '  const slug: string | undefined = inline.slug',
      '  return [name, slug]',
      '}',
      '',
    ].join('\n')
    // The declaration file of the page's sample.
    const sample = [
      "declare module '@orieljs/framework/contracts' {",
      '  interface ValidationRuleTypes<Parameters extends string = string> {',
      '    slug: { value: string }',
      '  }',
      '}',
      '',
      'export {}',
      '',
    ].join('\n')
    expect(typecheckAgainstDist(app, { 'types/validation.d.ts': sample })).toEqual([])
    const imported = `import type {} from '@orieljs/framework/contracts'\n\n${sample}`
    expect(typecheckAgainstDist(app, { 'types/validation.d.ts': imported })).toEqual([])
    // Without the declaration, the rule types nothing: the same app doesn't compile.
    expect(typecheckAgainstDist(app)).not.toEqual([])
  })

  test('at run time, what a query returns is an instance of the exported EloquentCollection and Collection', async () => {
    const main = await import(new URL('dist/index.js', framework).href)
    const contracts = await import(new URL('dist/contracts.js', framework).href)
    const db = new main.DatabaseManagerImpl({ default: 'sqlite', connections: { sqlite: { driver: 'sqlite', database: ':memory:' } } })
    const app = new main.Container()
    app.instance(contracts.DatabaseManager, db)
    main.Container.setInstance(app)
    try {
      await db.getSchemaBuilder().create('dist_collection_posts', (table: { id(): void }) => table.id())
      await db.table('dist_collection_posts').insert({ id: 1 })
      class DistCollectionPost extends main.Model {
        table = 'dist_collection_posts'
        timestamps = false
      }
      const rows = await DistCollectionPost.query().get()
      expect(rows).toBeInstanceOf(main.EloquentCollection)
      expect(rows).toBeInstanceOf(main.Collection)
      expect(main.collect([1])).toBeInstanceOf(main.Collection)
      expect(rows.count()).toBe(1)
    } finally {
      main.Model.clearBootedModels()
      main.Container.setInstance(undefined)
      await db.disconnectAll()
    }
  })
})
