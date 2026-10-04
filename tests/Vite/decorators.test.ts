import { decorators } from '@orieljs/vite'
import { expect, test } from 'vitest'

type Transform = (code: string, id: string) => { code: string } | undefined
const transform = decorators().transform as unknown as Transform

test('a class with TC39 decorators runs (the root config lowers them)', () => {
  const calls: string[] = []
  const KEY = Symbol('tag')
  const logged = (method: (this: unknown) => string, context: ClassMethodDecoratorContext) =>
    function (this: unknown) {
      calls.push(String(context.name))
      return method.call(this)
    }
  const tag = (_value: undefined, context: ClassFieldDecoratorContext) => {
    context.addInitializer(function (this: unknown) {
      ;(this as Record<symbol, string>)[KEY] = String(context.name)
    })
  }

  class Counter {
    @tag count = 1

    @logged
    increment(): string {
      this.count++
      return `count ${this.count}`
    }
  }

  const counter = new Counter()
  expect(counter.increment()).toBe('count 2')
  expect(calls).toEqual(['increment'])
  expect((counter as unknown as Record<symbol, string>)[KEY]).toBe('count')
})

test('lowers decorators in TypeScript sources and keeps JSX', () => {
  const output = transform("@On('saved')\nclass A { render() { return <div /> } }\n", '/app/Live/A.tsx')
  expect(output?.code).not.toMatch(/^\s*@On/m)
  expect(output?.code).toContain('__esDecorate')
  expect(output?.code).toContain('<div />')
})

test('leaves files without decorators alone, JSDoc tags included', () => {
  expect(transform('/**\n * @param name the name\n * @returns a greeting\n */\nexport const hi = (name: string) => name\n', '/app/a.ts')).toBeUndefined()
  expect(transform("const email = 'a@b.c'\n", '/app/a.ts')).toBeUndefined()
})

test('skips node_modules and non-TypeScript files', () => {
  expect(transform('@dec class A {}\n', '/app/node_modules/x/index.ts')).toBeUndefined()
  expect(transform('@dec class A {}\n', '/app/a.js')).toBeUndefined()
})
