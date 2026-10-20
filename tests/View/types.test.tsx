import { renderToString, type Renderable } from '@orieljs/view'
import { expect, test } from 'vitest'

// Compile-time checks: `pnpm typecheck` fails if the JSX typings regress. The test body is a runtime smoke test.

async function Posts({ titles }: { titles: string[] }) {
  await Promise.resolve()
  return <ul>{titles.map((title) => <li>{title}</li>)}</ul>
}

function Card({ title, children }: { title: string; children?: Renderable }) {
  return <section><h2>{title}</h2>{children}</section>
}

const typed = [
  <Posts titles={['a']} />, // async components are valid element types
  <Card title="t"><p>body</p></Card>, // children are passed through ElementChildrenAttribute
  <div class={['a', { b: true }]} style={{ marginTop: 1 }} data-x={1} o:click="save" />,
  <input type="text" disabled />,
  // @ts-expect-error: missing required prop
  <Card />,
  // @ts-expect-error: wrong prop type
  <Posts titles="a" />,
  // @ts-expect-error: dangerouslySetInnerHTML needs { __html }
  <div dangerouslySetInnerHTML="<b>x</b>" />,
  // @ts-expect-error: style is a string or a style object
  <div style={5} />,
  // @ts-expect-error: class values are strings, arrays or condition objects
  <div class={Symbol('x')} />,
  // @ts-expect-error: o:clik is not a Live directive or a DOM event
  <button o:clik="save" />,
  // @ts-expect-error: o:model takes a property name
  <input o:model={5} />,
]

test('the typed examples render', async () => {
  expect(await renderToString(typed.slice(0, 4))).toBe(
    '<ul><li>a</li></ul><section><h2>t</h2><p>body</p></section><div class="a b" style="margin-top:1px" data-x="1" o:click="save"></div><input type="text" disabled>',
  )
})
