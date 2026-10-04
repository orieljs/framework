import { join } from 'node:path'
import { Factory, FileViewFinder, raw } from '@orieljs/view'
import { expect, test } from 'vitest'

const factory = () => new Factory(new FileViewFinder([join(import.meta.dirname, 'fixtures', 'views')]))

test('renderToString renders TSX, async components, strings and Htmlables (Blade::render)', async () => {
  const views = factory()
  const Greeting = async ({ name }: { name: string }) => <b>{name}</b>
  expect(await views.renderToString(<p class="x">Hi <Greeting name="<Ann>" /></p>)).toBe('<p class="x">Hi <b>&lt;Ann&gt;</b></p>')
  expect(await views.renderToString('<b>')).toBe('&lt;b&gt;')
  expect(await views.renderToString(raw('<b>ok</b>'))).toBe('<b>ok</b>')
  expect(await views.renderToString(Promise.resolve(<i>{1}</i>))).toBe('<i>1</i>')
})

test('renderToString renders a view used as a node', async () => {
  const views = factory()
  expect(await views.renderToString(<main>{views.make('welcome', { name: 'Ann' })}</main>)).toBe('<main><h1>Welcome, Ann</h1></main>')
})
