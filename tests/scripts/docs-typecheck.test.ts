import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'

// Started as CI starts it (`pnpm docs:check`); under `bun --bun`, `node` is Bun.
const node = 'node'
let dir: string

function write(files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
}

const check = (...paths: string[]) =>
  spawnSync(node, ['scripts/docs-typecheck.mjs', `--fixtures=${join(dir, 'docs/fixtures')}`, ...paths.map((path) => join(dir, path))], { encoding: 'utf8' })

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'oriel-docs-check-'))
  write({
    'docs/fixtures/app/Models/Post.ts': "import { Model } from '@orieljs/framework'\n\nexport class Post extends Model {}\n",
    'docs/fixtures/types/models.d.ts': "declare module '../app/Models/Post' {\n  interface Post {\n    title: string\n  }\n}\n\nexport {}\n",
    'docs/good.md': [
      '# Good',
      '',
      '```ts title="routes/web.ts"',
      "import { Route } from '@orieljs/framework'",
      "import { Post } from '../app/Models/Post'",
      '',
      "Route.get('/posts/{post}', async (id: string) => (await Post.findOrFail(id)).title)",
      '```',
      '',
      'A snippet takes what it uses from the framework and the docs app:',
      '',
      '```ts',
      'const post = await Post.findOrFail(1)',
      "Route.get('/latest', () => post.title.toUpperCase())",
      '```',
      '',
      'Two blocks may declare the same global in different ways:',
      '',
      '```ts',
      'declare global {',
      '  var greeting: string',
      '}',
      '// ---cut---',
      "globalThis.greeting = 'Hello'",
      '```',
      '',
      '```ts',
      'declare global {',
      '  var greeting: number',
      '}',
      '// ---cut---',
      'globalThis.greeting = 1',
      '```',
      '',
      '```tsx title="resources/js/pages/Hello.tsx"',
      "import { usePage } from '@orieljs/inertia-react'",
      '',
      'export default function Hello() {',
      '  const { url } = usePage()',
      '  return <p>{url}</p>',
      '}',
      '```',
      '',
      '```ts nocheck',
      'not TypeScript at all',
      '```',
      '',
    ].join('\n'),
    'docs/bad.md': [
      '# Bad',
      '',
      '- A step:',
      '',
      '  ```ts',
      "  Route.gett('/x', () => 1)",
      '  ```',
      '',
      '```ts title="routes/web.ts"',
      '// @filename: app/Services/Greeter.ts',
      'export const greet = (name: string) => `Hi ${name}`',
      '// ---cut---',
      "import { greet } from '../app/Services/Greeter'",
      '',
      'greet(42)',
      '```',
      '',
      '```ts titel="x.ts"',
      'export {}',
      '```',
      '',
      '```ts title="app/Models/Post.ts"',
      "Route.get('/', () => 'no import')",
      '```',
      '',
    ].join('\n'),
  })
})

afterAll(() => rmSync(dir, { recursive: true, force: true }))

test('the docs that type-check pass, with a count', () => {
  const result = check('docs/good.md')
  expect(result.stderr).toBe('')
  expect(result.stdout).toMatch(/^Docs: 5 TypeScript blocks in 1 file \(1 marked nocheck\) type-check, [\d.]+s\n$/)
  expect(result.status).toBe(0)
}, 120_000)

test('each problem is reported at its line and column in the Markdown', () => {
  const result = check('docs/bad.md')
  const bad = join(dir, 'docs/bad.md')
  const lines = result.stderr.split('\n').filter((line) => line.includes('bad.md:'))
  expect(lines.map((line) => line.slice(line.indexOf('bad.md:')))).toEqual([
    'bad.md:18 - unknown fence attribute "titel="x.ts""',
    "bad.md:6:9 - error TS2551: Property 'gett' does not exist on type 'Facade<BaseRouter, object>'. Did you mean 'get'?",
    "bad.md:15:7 - error TS2345: Argument of type 'number' is not assignable to parameter of type 'string'.",
    "bad.md:23:1 - error TS2304: Cannot find name 'Route'.",
  ])
  expect(lines[0]).toContain(bad)
  expect(result.stderr).toMatch(/Docs: 4 problems in 4 TypeScript blocks in 1 file, [\d.]+s/)
  expect(result.status).toBe(1)
}, 120_000)
