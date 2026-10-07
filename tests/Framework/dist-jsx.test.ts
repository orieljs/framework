import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'

const framework = new URL('../../src/Oriel/Framework/', import.meta.url)

// The compiler run takes about a second alone, and several times that on a busy machine: 30 s, not the default 5.
describe.skipIf(!existsSync(new URL('dist/index.d.ts', framework)))('built framework JSX types', { timeout: 30_000 }, () => {
  test('a tsx consumer using the framework as jsxImportSource typechecks against the built declarations', () => {
    // Inside tests/ so the repository's typescript and @types/node resolve; the .tmp-app- prefix is gitignored.
    const dir = mkdtempSync(join(fileURLToPath(new URL('./', import.meta.url)), '.tmp-app-jsx-'))
    try {
      mkdirSync(join(dir, 'node_modules/@orieljs'), { recursive: true })
      symlinkSync(fileURLToPath(framework), join(dir, 'node_modules/@orieljs/framework'), 'dir')
      const file = join(dir, 'view.tsx')
      writeFileSync(
        file,
        [
          "import { renderToString, type OrielElement } from '@orieljs/framework'",
          'const element: OrielElement = <div class="x">hi</div>',
          'export const html: Promise<string> = renderToString(<div>{element}</div>)',
          '',
        ].join('\n'),
      )
      const program = ts.createProgram([file], {
        target: ts.ScriptTarget.ES2023,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        jsx: ts.JsxEmit.ReactJSX,
        jsxImportSource: '@orieljs/framework',
        strict: true,
        skipLibCheck: true,
        noEmit: true,
        types: ['node'],
      })
      const errors = ts.getPreEmitDiagnostics(program).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
      expect(errors).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
