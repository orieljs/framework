import type { Class, EventDispatcher, Listener } from '@orieljs/contracts'

type Callable = (...payload: unknown[]) => unknown

/** A tiny in-memory EventDispatcher: string events only, listeners called with the payload spread. */
export class FakeEvents implements EventDispatcher {
  readonly listeners = new Map<string, Callable[]>()
  readonly fired: string[] = []

  listen<E>(events: Class<E> | string | Array<Class<E> | string>, listener: Listener<E>): void {
    for (const event of [events].flat()) {
      const name = typeof event === 'string' ? event : event.name
      this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener as unknown as Callable])
    }
  }

  hasListeners(event: Class<unknown> | string): boolean {
    return (this.listeners.get(typeof event === 'string' ? event : event.name)?.length ?? 0) > 0
  }

  async dispatch(event: object | string, payload: unknown[] = []): Promise<unknown[]> {
    const name = String(event)
    this.fired.push(name)
    const results: unknown[] = []
    for (const listener of this.listeners.get(name) ?? []) results.push(await listener(...payload))
    return results
  }

  async until(event: object | string, payload: unknown[] = []): Promise<unknown> {
    const name = String(event)
    this.fired.push(name)
    for (const listener of this.listeners.get(name) ?? []) {
      const result = await listener(...payload)
      if (result !== undefined) return result
    }
    return undefined
  }

  subscribe(): void {}

  forget(event: Class<unknown> | string): void {
    this.listeners.delete(typeof event === 'string' ? event : event.name)
  }
}
