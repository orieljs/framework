import { token } from './Container'
import type { Responsable } from './Support'

/** The Inertia page object (protocol v2). */
export interface InertiaPage {
  component: string
  props: Record<string, unknown>
  url: string
  version: string | null
  encryptHistory?: boolean
  clearHistory?: boolean
  mergeProps?: string[]
  deferredProps?: Record<string, string[]>
}

export interface InertiaResponse extends Responsable {
  with(key: string | Record<string, unknown>, value?: unknown): this
  withViewData(key: string | Record<string, unknown>, value?: unknown): this
}

export type PropCallback<T = unknown> = () => T | Promise<T>

export interface InertiaFactory {
  render(component: string, props?: Record<string, unknown>): InertiaResponse
  share(key: string | Record<string, unknown>, value?: unknown): void
  getShared(key?: string): unknown
  version(version: string | (() => string | Promise<string>)): void
  /** Only evaluated on partial reloads that ask for it. */
  optional<T>(callback: PropCallback<T>): unknown
  /** Loaded in a follow-up request after the first render. */
  defer<T>(callback: PropCallback<T>, group?: string): unknown
  /** Always included, even in partial reloads. */
  always<T>(value: T | PropCallback<T>): unknown
  /** Merged with the existing client-side value instead of replacing it. */
  merge<T>(value: T | PropCallback<T>): unknown
  /** 409 + X-Inertia-Location for external redirects. */
  location(url: string): Response
  setRootView(view: string): void
}
export const InertiaFactory = token<InertiaFactory>('Inertia.Factory')
