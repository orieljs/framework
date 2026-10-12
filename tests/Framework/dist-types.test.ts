import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'

const framework = new URL('../../src/Oriel/Framework/', import.meta.url)

/** Type-checks `source` as an app would, against the built declarations (dist/*.d.ts), and returns the errors. */
function typecheckAgainstDist(source: string): string[] {
  // Inside tests/ so the repository's typescript and @types/node resolve; the .tmp-app- prefix is gitignored.
  const dir = mkdtempSync(join(fileURLToPath(new URL('./', import.meta.url)), '.tmp-app-types-'))
  try {
    mkdirSync(join(dir, 'node_modules/@orieljs'), { recursive: true })
    symlinkSync(fileURLToPath(framework), join(dir, 'node_modules/@orieljs/framework'), 'dir')
    const file = join(dir, 'app.ts')
    writeFileSync(file, source)
    const program = ts.createProgram([file], {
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

  test('the exported Collection is the class queries return: one declaration', () => {
    const errors = typecheckAgainstDist(
      [
        "import { Collection, Model, collect } from '@orieljs/framework'",
        'class Post extends Model {}',
        'export async function rows(): Promise<Collection<Post>> {',
        '  let rows = await Post.query().get()',
        '  rows = new Collection<Post>()',
        '  rows = collect<Post>([])',
        '  return rows',
        '}',
        '',
      ].join('\n'),
    )
    expect(errors).toEqual([])
  })

  test('at run time, what a query returns is an instance of the exported Collection', async () => {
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
