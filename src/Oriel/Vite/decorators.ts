import ts from 'typescript'
import type { Plugin } from 'vite'

/** A line that starts with a decorator: `@On('saved')`, `@Locked id = 1`, `@Computed get total()`. JSDoc tags start with `*`. */
const DECORATOR = /^[ \t]*@[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*(?:\(|\s)/m

/**
 * Lowers TC39 standard decorators with the TypeScript compiler. Vite 8 transforms TypeScript with Oxc, which only
 * knows legacy decorators and leaves standard ones in place; Node can't run them (Bun can). TypeScript's output
 * keeps JSX, imports and modern syntax, so Vite's own transform still handles the rest.
 */
export function decorators(): Plugin {
  return {
    name: 'oriel:decorators',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0]!
      if (!/\.[cm]?tsx?$/.test(file) || file.includes('/node_modules/') || !DECORATOR.test(code)) return
      const output = ts.transpileModule(code, {
        fileName: file,
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
          jsx: ts.JsxEmit.Preserve,
          experimentalDecorators: false,
          useDefineForClassFields: true,
          verbatimModuleSyntax: false,
          isolatedModules: true,
          sourceMap: true,
        },
      })
      return { code: output.outputText, map: output.sourceMapText }
    },
  }
}
