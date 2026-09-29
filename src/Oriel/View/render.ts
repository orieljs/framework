import { Fragment, isElement, type OrielElement, type Renderable } from './Element'
import { e, isHtmlable } from './Html'
import { assertValidName, renderAttributes } from './attributes'
import { ViewRenderError } from './errors'

/** Elements that never have children or a closing tag. */
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])

/** Where rendered HTML goes. flush() is called before every await, so a stream sends what is ready. */
interface Sink {
  write(html: string): void
  flush(): void
}

interface Renderer {
  render(): Promise<string>
}

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof value === 'object' && value !== null && typeof (value as PromiseLike<unknown>).then === 'function'

/** A View (or anything with an async render() and toHtml()) used as a child, like Blade's @include. */
const isRenderer = (value: object): value is Renderer =>
  typeof (value as Partial<Renderer>).render === 'function' && isHtmlable(value)

async function write(node: Renderable, sink: Sink): Promise<void> {
  if (node === null || node === undefined || typeof node === 'boolean') return
  if (typeof node === 'string') return sink.write(e(node))
  if (typeof node === 'number' || typeof node === 'bigint') return sink.write(String(node))
  if (isElement(node)) return writeElement(node, sink)
  if (isThenable(node)) {
    sink.flush()
    const resolved: unknown = await (node as PromiseLike<unknown>)
    return write(resolved as Renderable, sink)
  }
  if (isRenderer(node)) {
    sink.flush()
    return sink.write(await node.render())
  }
  if (isHtmlable(node)) return sink.write(node.toHtml())
  if (typeof (node as Iterable<Renderable>)[Symbol.iterator] === 'function') {
    for (const child of node as Iterable<Renderable>) await write(child, sink)
    return
  }
  throw new ViewRenderError(`Objects are not valid as a child (found: object with keys {${Object.keys(node).join(', ')}}).`)
}

async function writeElement(element: OrielElement, sink: Sink): Promise<void> {
  const { type, props } = element
  if (type === Fragment) return write(props.children as Renderable, sink)
  if (typeof type === 'function') {
    const result = (type as (props: unknown) => unknown)(props)
    if (isThenable(result)) sink.flush()
    const resolved: unknown = await result
    return write(resolved as Renderable, sink)
  }
  if (typeof type !== 'string') throw new ViewRenderError(`Invalid element type [${String(type)}].`)
  assertValidName(type, 'tag')

  const inner = props.dangerouslySetInnerHTML as { __html?: unknown } | undefined
  const hasChildren = props.children !== undefined && props.children !== null
  if (inner !== undefined && hasChildren) {
    throw new ViewRenderError(`<${type}> can't have both children and dangerouslySetInnerHTML.`)
  }
  // A document root gets its doctype: TSX has no syntax for <!DOCTYPE html>.
  if (type === 'html') sink.write('<!DOCTYPE html>')
  sink.write(`<${type}${renderAttributes(props)}>`)
  if (VOID.has(type.toLowerCase())) {
    if (hasChildren || inner !== undefined) throw new ViewRenderError(`<${type}> is a void element and can't have children.`)
    return
  }
  if (inner !== undefined) sink.write(String(inner.__html ?? ''))
  else await write(props.children as Renderable, sink)
  sink.write(`</${type}>`)
}

/** Renders JSX (or any Renderable) to an HTML string. Async components and promises are awaited in order. */
export async function renderToString(node: Renderable): Promise<string> {
  const parts: string[] = []
  await write(node, { write: (html) => void parts.push(html), flush: () => {} })
  return parts.join('')
}

/** Renders to a UTF-8 byte stream, sending everything rendered so far each time rendering waits on a promise. */
export function renderToStream(node: Renderable): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let buffer = ''
      const sink: Sink = {
        write: (html) => void (buffer += html),
        flush: () => {
          if (buffer === '') return
          controller.enqueue(encoder.encode(buffer))
          buffer = ''
        },
      }
      try {
        await write(node, sink)
        sink.flush()
        controller.close()
      } catch (error) {
        controller.error(error)
      }
    },
  })
}
