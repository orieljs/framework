import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Application, Mail } from '@orieljs/framework'
import { ConfigRepository, ConsoleKernel, MailManager, type Application as AppContract, type Mailable } from '@orieljs/framework/contracts'
import { TestCase } from '@orieljs/framework/testing'
import ts from 'typescript'
import { afterAll, afterEach, beforeEach, expect, test } from 'vitest'

// Inside tests/ so the repository's typescript and @orieljs/* resolve; the .tmp-app- prefix is gitignored.
const app = mkdtempSync(join(import.meta.dirname, '.tmp-app-make-'))
afterAll(() => rmSync(app, { recursive: true, force: true }))

const write = (path: string, contents: string) => {
  mkdirSync(dirname(join(app, path)), { recursive: true })
  writeFileSync(join(app, path), contents)
}
write('config/app.ts', `export default { name: 'Generators', env: 'testing', key: 'base64:${Buffer.alloc(32, 7).toString('base64')}' }\n`)
// The skeleton's base controller and a User model, which generated controllers and policies import.
write(
  'app/Http/Controllers/Controller.ts',
  `import { Controller as BaseController } from '@orieljs/framework'\n\nexport abstract class Controller extends BaseController {}\n`,
)
write('app/Models/User.ts', `import { Model } from '@orieljs/framework'\n\nexport class User extends Model {}\n`)

class GeneratorTest extends TestCase {
  static override hooks = { beforeEach, afterEach }
  override createApplication() {
    return Application.configure({ basePath: app }).create()
  }
  protected override defineEnvironment(application: AppContract): void {
    application.make(ConfigRepository).set('mail.default', 'array')
  }
}
const t = GeneratorTest.boot()

/** Type errors in `files`, compiled like an app: the framework as the JSX source, through its TypeScript sources. */
function typeErrors(files: string[]): string[] {
  const program = ts.createProgram(files, {
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    customConditions: ['oriel-source'],
    jsx: ts.JsxEmit.ReactJSX,
    jsxImportSource: '@orieljs/framework',
    strict: true,
    noUncheckedIndexedAccess: true,
    noImplicitOverride: true,
    verbatimModuleSyntax: true,
    skipLibCheck: true,
    noEmit: true,
    types: ['node'],
  })
  return files.flatMap((file) => {
    const source = program.getSourceFile(file)!
    return [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)].map(
      (d) => `${file.slice(app.length + 1)}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`,
    )
  })
}

test('make:model Post -a writes files that compile together, routed as a resource', async () => {
  const kernel = t.app.make(ConsoleKernel)
  expect(await kernel.call('make:model', { name: 'Post', '--all': true })).toBe(0)
  expect(await kernel.call('make:controller', { name: 'ShowDashboardController', '--invokable': true })).toBe(0)
  write(
    'routes/web.ts',
    `import { Route } from '@orieljs/framework'
import { PostController } from '../app/Http/Controllers/PostController'
import { ShowDashboardController } from '../app/Http/Controllers/ShowDashboardController'

Route.resource('posts', PostController)
Route.get('/dashboard', ShowDashboardController)
`,
  )
  const [migration] = readdirSync(join(app, 'database/migrations')).filter((file) => file.endsWith('_create_posts_table.ts'))
  expect(migration).toBeDefined()
  const files = [
    'app/Models/Post.ts',
    'app/Http/Controllers/PostController.ts',
    'app/Http/Controllers/ShowDashboardController.ts',
    'app/Http/Requests/StorePostRequest.ts',
    'app/Http/Requests/UpdatePostRequest.ts',
    'app/Policies/PostPolicy.ts',
    'database/factories/PostFactory.ts',
    'database/seeders/PostSeeder.ts',
    `database/migrations/${migration}`,
    'routes/web.ts',
  ].map((file) => join(app, file))
  expect(typeErrors(files)).toEqual([])
}, 60_000)

test('make:mail writes a mailable and its view that compile and send', async () => {
  const kernel = t.app.make(ConsoleKernel)
  expect(await kernel.call('make:mail', { name: 'OrderShipped' })).toBe(0)
  const mailable = join(app, 'app/Mail/OrderShipped.ts')
  const view = join(app, 'resources/views/mail/order-shipped.tsx')
  expect(typeErrors([mailable, view])).toEqual([])

  const { OrderShipped } = (await import(mailable)) as { OrderShipped: new () => Mailable }
  await Mail.to('ann@example.com').sendNow(new OrderShipped())
  const [sent] = (t.app.make(MailManager).mailer('array') as unknown as { transport: { sent: Array<{ html?: string; subject: string }> } }).transport.sent
  expect(sent?.subject).toBe('Order Shipped')
  expect(sent?.html).toBe('<div><p>The body of your message.</p></div>')
}, 60_000)

test('make:resource writes a resource and a collection that compile with the app', async () => {
  const kernel = t.app.make(ConsoleKernel)
  expect(await kernel.call('make:resource', { name: 'PostResource' })).toBe(0)
  expect(await kernel.call('make:resource', { name: 'PostCollection' })).toBe(0)
  const files = ['app/Http/Resources/PostResource.ts', 'app/Http/Resources/PostCollection.ts'].map((file) => join(app, file))
  expect(typeErrors(files)).toEqual([])
}, 60_000)
