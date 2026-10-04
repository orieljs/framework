import { token } from './Container'
import type { Htmlable } from './Support'

export interface View extends Htmlable {
  readonly name: string
  with(key: string | Record<string, unknown>, value?: unknown): this
  render(): Promise<string>
}

/** Resolves 'posts.index' → resources/views/posts/index.tsx and renders it to HTML on the server. */
export interface ViewFactory {
  make(name: string, data?: Record<string, unknown>): View
  exists(name: string): boolean
  share(key: string | Record<string, unknown>, value?: unknown): void
  composer(views: string | string[], composer: (view: View) => void | Promise<void>): void
  /** Renders TSX (an element, a string, an Htmlable, a View, promises of them) to HTML, like Blade::render(). */
  renderToString(node: unknown): Promise<string>
}
export const ViewFactory = token<ViewFactory>('View.Factory')
