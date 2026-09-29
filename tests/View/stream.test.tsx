import { renderToStream, type Renderable } from '@orieljs/view'
import { describe, expect, test } from 'vitest'

async function chunks(stream: ReadableStream<Uint8Array>): Promise<string[]> {
  const decoder = new TextDecoder()
  const out: string[] = []
  for await (const chunk of stream) out.push(decoder.decode(chunk))
  return out
}

describe('renderToStream', () => {
  test('streams the same HTML as renderToString, as UTF-8 bytes', async () => {
    const parts = await chunks(renderToStream(<p title="é">naïve &amp; {'<b>'}</p>))
    expect(parts.join('')).toBe('<p title="é">naïve &amp; &lt;b&gt;</p>') // JSX text decodes &amp; to &
  })

  test('sends what is ready before waiting on an async component', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    async function Slow() {
      await gate
      return <main>late</main>
    }
    const reader = renderToStream(<body><header>early</header><Slow /></body>).getReader()
    const first = await reader.read()
    expect(new TextDecoder().decode(first.value)).toBe('<body><header>early</header>')
    release()
    const rest: string[] = []
    for (let next = await reader.read(); !next.done; next = await reader.read()) rest.push(new TextDecoder().decode(next.value))
    expect(rest.join('')).toBe('<main>late</main></body>')
  })

  test('a render error errors the stream', async () => {
    const Broken = (): Renderable => {
      throw new Error('boom')
    }
    await expect(chunks(renderToStream(<div><Broken /></div>))).rejects.toThrow('boom')
  })
})
