/**
 * The automatic JSX runtime (`jsxImportSource: "@orieljs/view"`). jsx() only describes elements; rendering
 * (escaping, async components) happens in renderToString()/renderToStream().
 */
import type { ClassValue, StyleObject } from './attributes'
import type { LiveDirectiveAttributes, LiveEventAttributes, OtherAttributes } from './directives'
import { createElement, Fragment, type Component, type ElementType, type OrielElement, type Props, type Renderable } from './Element'

export { Fragment }

export function jsx(type: ElementType, props: Props | null, key?: string | number): OrielElement {
  return createElement(type, props, key)
}

/** Same as jsx(); the compiler uses it when there are several static children. */
export const jsxs = jsx

/**
 * Attributes every intrinsic element accepts. Any attribute is allowed (hx-*, x-*, data-*, …) except an `o:` name
 * that isn't a Live directive or `o:<event>` (directives.ts), so a typo such as `o:clik` doesn't compile. An `o:` form
 * with a `-` that the type doesn't list compiles unchecked (TypeScript doesn't check a hyphenated JSX name the type
 * leaves out), and a custom event name is spread: `<div {...{ 'o:saved': 'refresh' }} />`.
 */
export interface HtmlAttributes extends OtherAttributes, LiveDirectiveAttributes, LiveEventAttributes {
  children?: Renderable
  class?: ClassValue
  className?: ClassValue
  style?: string | StyleObject
  dangerouslySetInnerHTML?: { __html: string }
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
