import type { Htmlable } from '@orieljs/contracts'

/** Marks the objects jsx() returns (Symbol.for, so two copies of the package agree). */
export const ELEMENT: unique symbol = Symbol.for('oriel:view.element')

export type Props = Record<string, unknown>

/** Anything that can appear as a child: text is escaped, Htmlable is emitted as-is, promises are awaited. */
export type Renderable =
  | OrielElement
  | string
  | number
  | bigint
  | boolean
  | null
  | undefined
  | Htmlable
  | Promise<Renderable>
  | Iterable<Renderable>

/** A function component. It may be async: the renderer awaits it. */
export type Component<P = Props> = (props: P) => Renderable | Promise<Renderable>

/**
 * `<>…</>` and `<Fragment>`: renders its children only. A symbol at runtime; typed as a component so that
 * `<Fragment>` type-checks as a JSX tag.
 */
export const Fragment = Symbol.for('oriel:view.fragment') as unknown as (props: { children?: Renderable }) => Renderable

export type ElementType = string | Component<never>

/** What `<div />` evaluates to: an inert description, rendered later by renderToString()/renderToStream(). */
export interface OrielElement {
  readonly [ELEMENT]: true
  readonly type: ElementType
  readonly props: Props
  readonly key: string | number | undefined
}

export function createElement(type: ElementType, props: Props | null | undefined, key?: string | number): OrielElement {
  return { [ELEMENT]: true, type, props: props ?? {}, key }
}

export function isElement(value: unknown): value is OrielElement {
  return typeof value === 'object' && value !== null && (value as Record<symbol, unknown>)[ELEMENT] === true
}
