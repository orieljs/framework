import { createComponent, createMemo, type JSX } from 'solid-js'
import { When } from './show'
import { usePage } from './usePage'

export interface DeferredProps {
  /** The deferred prop (or props) to wait for. */
  data: string | string[]
  /** Shown until every prop has arrived. */
  fallback: JSX.Element
  children?: JSX.Element
}

/** Renders `fallback` until the deferred props in `data` have loaded, then the children. */
export function Deferred(props: DeferredProps): JSX.Element {
  const page = usePage()
  const keys = createMemo(() => (Array.isArray(props.data) ? props.data : [props.data]))
  return createComponent(When, {
    get when() {
      return keys().every((key) => (page.props as Record<string, unknown>)[key] !== undefined)
    },
    get fallback() {
      return props.fallback
    },
    get children() {
      return props.children
    },
  })
}
