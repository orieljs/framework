import { children as resolveChildren, createRenderEffect, getOwner, onCleanup, runWithOwner, sharedConfig, useContext, type JSX } from 'solid-js'
import { insert, isServer, resolveSSRNode } from 'solid-js/web'
import { HeadContext } from './context'

export interface HeadProps {
  /** The page title (passed through createInertiaApp's `title` callback). */
  title?: string
  /** Head tags: `<meta>`, `<link>`, … A `head-key` attribute replaces the tag with the same key from a layout. */
  children?: JSX.Element
}

const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// A tag's name and attributes. Values are double-quoted (Solid's server output, outerHTML), so they may hold `>`.
const OPENING_TAG = /^<([a-zA-Z][\w-]*)((?:\s+[^\s"'>/=]+(?:="[^"]*")?)*)/
const ATTRIBUTE = /\s+([^\s"'>/=]+)(?:="([^"]*)")?/g

/** One tag as the head manager wants it: marked `data-inertia` (the `head-key`, or empty), no hydration key. */
function markTag(html: string): string {
  const tag = OPENING_TAG.exec(html)
  if (tag === null) return html
  let key: string | undefined
  let marked = false
  const attributes = (tag[2] ?? '').replace(ATTRIBUTE, (attribute, name: string, value: string | undefined) => {
    if (name === 'data-hk') return ''
    if (name === 'head-key') {
      key = value ?? ''
      return ''
    }
    if (name === 'data-inertia') marked = true
    return attribute
  })
  const mark = key !== undefined ? ` data-inertia="${key}"` : marked ? '' : ' data-inertia=""'
  return `<${tag[1]}${mark}${attributes}${html.slice(tag[0].length)}`
}

/**
 * Sets the document title and head tags for the current page through core's head manager:
 * `<Head title="Posts"><meta name="description" content="…" /></Head>`. On the server the tags go into the SSR
 * response's `head`; in the browser they replace the previous page's tags.
 */
export function Head(props: HeadProps): JSX.Element {
  const manager = useContext(HeadContext)
  if (manager === undefined) throw new Error('<Head> must be rendered inside the Inertia app (createInertiaApp).')
  const provider = manager.createProvider()
  // Not on the server: disposing the render root would run this and wipe the head before the response reads it.
  if (!isServer) onCleanup(() => provider.disconnect())
  const title = () => (props.title === undefined ? [] : [`<title data-inertia="">${escapeHtml(props.title)}</title>`])

  if (isServer) {
    const tags = resolveChildren(() => props.children)
      .toArray()
      .map((node) => resolveSSRNode(node))
      .filter((html) => html.startsWith('<'))
    provider.update([...title(), ...tags.map(markTag)])
    return null
  }

  // In the browser the tags render into a detached element, so Solid keeps their attributes up to date; every
  // change is sent to the head manager. Never while hydrating: the server sent no markup for them.
  const owner = getOwner()
  const start = () => {
    const container = document.createElement('div')
    const commit = () => provider.update([...title(), ...Array.from(container.children, (element) => markTag(element.outerHTML))])
    const observer = new window.MutationObserver(commit)
    observer.observe(container, { subtree: true, childList: true, attributes: true, characterData: true })
    onCleanup(() => observer.disconnect())
    insert(container, () => props.children)
    createRenderEffect(commit)
  }
  if (sharedConfig.context) queueMicrotask(() => runWithOwner(owner, start))
  else start()
  return null
}
