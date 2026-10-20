import { describe, expect, test } from 'vitest'
import { extractBlocks, parseInfo, splitBlock } from '../../scripts/docs/blocks.mjs'

describe('fence info', () => {
  test('reads the language, the title, the tab and nocheck', () => {
    expect(parseInfo('tsx title="resources/js/pages/Posts/Index.tsx" tab="React"')).toEqual({
      lang: 'tsx',
      title: 'resources/js/pages/Posts/Index.tsx',
      tab: 'React',
      nocheck: false,
      unknown: [],
    })
    expect(parseInfo('ts nocheck')).toMatchObject({ lang: 'ts', nocheck: true, title: undefined })
    expect(parseInfo('')).toMatchObject({ lang: '', unknown: [] })
  })

  test('reports the words it does not know', () => {
    expect(parseInfo('ts titel="x.ts" no-check').unknown).toEqual(['titel="x.ts"', 'no-check'])
  })
})

describe('extracting blocks', () => {
  test('finds each fence with its line, in order', () => {
    const blocks = extractBlocks('# Title\n\n```ts title="a.ts"\nconst a = 1\n```\n\ntext\n\n~~~sh\nnpm test\n~~~\n')
    expect(blocks.map(({ lang, title, line, lines }) => ({ lang, title, line, lines }))).toEqual([
      { lang: 'ts', title: 'a.ts', line: 3, lines: ['const a = 1'] },
      { lang: 'sh', title: undefined, line: 9, lines: ['npm test'] },
    ])
  })

  test('keeps a shorter fence inside a longer one as content', () => {
    const [block] = extractBlocks('````md\n```ts\nx\n```\n````\n')
    expect(block?.lines).toEqual(['```ts', 'x', '```'])
  })

  test('strips the indentation of a fence in a list item and the markers of one in a blockquote', () => {
    const [listed, quoted] = extractBlocks('- step\n\n   ```ts\n   if (a) {\n     b()\n   }\n   ```\n\n> [!NOTE]\n> ```ts\n> c()\n> ```\n')
    expect(listed).toMatchObject({ line: 3, column: 3, lines: ['if (a) {', '  b()', '}'] })
    expect(quoted).toMatchObject({ line: 10, column: 2, lines: ['c()'] })
  })

  test('runs an unclosed fence to the end of the file', () => {
    expect(extractBlocks('```ts\nconst a = 1\n')[0]?.lines).toEqual(['const a = 1', ''])
  })
})

describe('splitting a block', () => {
  const block = (text: string, title?: string) => ({ ...parseInfo(`ts${title ? ` title="${title}"` : ''}`), line: 10, column: 0, lines: text.split('\n') })

  test('shows only what follows the cut, and compiles the prelude as the start of the file', () => {
    const split = splitBlock(block("import { Route } from '@orieljs/framework'\n// ---cut---\nRoute.get('/', () => 'Hi')", 'routes/web.ts'))
    expect(split.shown).toBe("Route.get('/', () => 'Hi')")
    expect(split.problems).toEqual([])
    expect(split.files).toEqual([
      {
        path: 'routes/web.ts',
        lines: [
          { text: "import { Route } from '@orieljs/framework'", md: 11 },
          { text: "Route.get('/', () => 'Hi')", md: 13 },
        ],
      },
    ])
  })

  test('a block without a cut shows everything; one without a title is a snippet', () => {
    const split = splitBlock(block('const a = 1'))
    expect(split.shown).toBe('const a = 1')
    expect(split.files[0]?.path).toBe('snippet.ts')
  })

  test('@filename starts a hidden file of the docs app', () => {
    const split = splitBlock(block("// @filename: app/Services/Greeter.ts\nexport const greet = (name: string) => name\n// ---cut---\nimport { greet } from '../app/Services/Greeter'", 'routes/web.ts'))
    expect(split.files.map((file) => [file.path, file.lines.map((line) => line.md)])).toEqual([
      ['routes/web.ts', [14]],
      ['app/Services/Greeter.ts', [12]],
    ])
  })

  test('reports two cuts, a file given twice, and @filename after the cut', () => {
    expect(splitBlock(block('a\n// ---cut---\nb\n// ---cut---\nc')).problems).toEqual(['more than one "// ---cut---" line'])
    expect(splitBlock(block('// @filename: a.ts\n// @filename: a.ts\n// ---cut---\nx')).problems).toEqual(['the file a.ts is given twice'])
    expect(splitBlock(block('x\n// @filename: a.ts')).problems).toEqual(['a "// @filename:" line must come before the cut'])
  })
})
