/**
 * The automatic JSX runtime (`jsxImportSource: "@orieljs/view"`). jsx() only describes elements; rendering
 * (escaping, async components) happens in renderToString()/renderToStream().
 */
import type { ClassValue, StyleObject } from './attributes'
import { createElement, Fragment, type Component, type ElementType, type OrielElement, type Props, type Renderable } from './Element'

export { Fragment }

export function jsx(type: ElementType, props: Props | null, key?: string | number): OrielElement {
  return createElement(type, props, key)
}

/** Same as jsx(); the compiler uses it when there are several static children. */
export const jsxs = jsx

/** Attributes every intrinsic element accepts. Unknown attributes (hx-*, x-*, o:click, …) are allowed. */
export interface HtmlAttributes {
  children?: Renderable
  class?: ClassValue
  className?: ClassValue
  style?: string | StyleObject
  dangerouslySetInnerHTML?: { __html: string }
  [attribute: string]: unknown
}

export declare namespace JSX {
  type Element = OrielElement
  /** Lets components be async: `async function Posts() { … }` is a valid element type. */
  type ElementType = string | Component<never>
  interface ElementChildrenAttribute {
    children: unknown
  }
  interface IntrinsicAttributes {
    key?: string | number
  }
  interface IntrinsicElements {
    [element: string]: HtmlAttributes
  }
}
