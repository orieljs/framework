import { token, type Class } from './Container'
import type { HttpResponse } from './Http'

export interface Arrayable<T = unknown> {
  toArray(): T
}
export interface Jsonable {
  toJson(): string
}
export interface Htmlable {
  toHtml(): string
}
/** Anything a controller can return that knows how to become a Response. */
export interface Responsable {
  toResponse(request: unknown): Response | HttpResponse | Promise<Response | HttpResponse>
}
/** The minimal collection surface contracts rely on (implemented by @orieljs/collections). */
export interface Enumerable<T> extends Iterable<T>, Arrayable<unknown[]> {
  all(): T[]
  count(): number
  isEmpty(): boolean
}

export interface ClassRegistry {
  /** Registers under `name` (default: cls.name). Throws if the name is already taken by a different class. */
  register(cls: Class<unknown>, name?: string): string
  nameOf(cls: Class<unknown>): string | undefined
  resolve<T = unknown>(name: string): Class<T>
  has(name: string): boolean
}
export const ClassRegistry = token<ClassRegistry>('Support.ClassRegistry')
