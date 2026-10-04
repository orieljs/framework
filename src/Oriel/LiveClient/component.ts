import { dataGet, dataSet, extract } from './utils'

/** The server's snapshot (opaque to the client except for `data` and `memo.name`). */
export interface Snapshot {
  data: Record<string, unknown>
  memo: { id: string; name: string; [key: string]: unknown }
  checksum: string
}

/** The effects a component receives (the contract's LiveEffects). */
export interface Effects {
  html?: string
  dispatches?: Array<{ name: string; params: Record<string, unknown>; self?: true; to?: string }>
  listeners?: string[]
  redirect?: string
  redirectUsingNavigate?: true
  returns?: unknown[]
}

export interface QueuedCall {
  method: string
  params: unknown[]
  resolve(value: unknown): void
  reject(error: unknown): void
}

/** One commit: the updates and calls of one component sent in one request. */
export interface Commit {
  component: Component
  updates: Record<string, unknown>
  calls: QueuedCall[]
}

/** Implemented in request.ts (set by it, so this module has no import cycle). */
export const scheduler: { schedule(component: Component): void } = { schedule: () => undefined }

/** A server component living in the page (Livewire's Component + $wire). */
export class Component {
  readonly id: string
  readonly name: string
  snapshot: Snapshot
  snapshotJson: string
  /** The client-side data: the last snapshot's data plus the updates not sent yet. */
  data: Record<string, unknown>
  listeners: string[]
  inFlight = false
  /** Run when the component goes away (event listeners, poll timers). */
  readonly cleanups: Array<() => void> = []
  #updates: Record<string, unknown> = {}
  #calls: QueuedCall[] = []

  constructor(public el: Element) {
    this.snapshotJson = el.getAttribute('o:snapshot') ?? '{}'
    this.snapshot = JSON.parse(this.snapshotJson) as Snapshot
    this.id = el.getAttribute('o:id') ?? this.snapshot.memo.id
    this.name = this.snapshot.memo.name
    this.data = extract([this.snapshot.data, { s: 'obj' }]) as Record<string, unknown>
    const effects = JSON.parse(el.getAttribute('o:effects') ?? '{}') as Effects
    this.listeners = effects.listeners ?? []
  }

  get(path: string): unknown {
    return dataGet(this.data, path)
  }

  /** Sets data locally; it reaches the server with the next request (`live` sends one now). */
  set(path: string, value: unknown, live = false): Promise<void> {
    dataSet(this.data, path, value)
    this.#updates[path] = value
    return live ? this.commit() : Promise.resolve()
  }

  /** Calls a public method (or $refresh, $set, $toggle) on the server; resolves with its return value. */
  call(method: string, params: unknown[] = []): Promise<unknown> {
    return new Promise((resolve, reject) => {
      this.#calls.push({ method, params, resolve, reject })
      scheduler.schedule(this)
    })
  }

  /** Sends pending updates (Livewire's $commit). */
  commit(): Promise<void> {
    return this.call('$refresh').then(() => undefined)
  }

  hasWork(): boolean {
    return this.#calls.length > 0 || Object.keys(this.#updates).length > 0
  }

  /** Takes everything queued for the request about to be sent. */
  take(): Commit {
    const commit: Commit = { component: this, updates: this.#updates, calls: this.#calls }
    this.#updates = {}
    this.#calls = []
    return commit
  }

  /** Puts back the updates of a request that failed, so the next one sends them; values set since then win. */
  restore(updates: Record<string, unknown>): void {
    this.#updates = { ...updates, ...this.#updates }
  }

  /** A new snapshot from the server; updates made while the request was in flight are kept. */
  receive(snapshotJson: string): void {
    this.snapshotJson = snapshotJson
    this.snapshot = JSON.parse(snapshotJson) as Snapshot
    this.data = extract([this.snapshot.data, { s: 'obj' }]) as Record<string, unknown>
    for (const [path, value] of Object.entries(this.#updates)) dataSet(this.data, path, value)
  }

  destroy(): void {
    for (const cleanup of this.cleanups.splice(0)) cleanup()
  }
}

/** Every live component on the page, by id. */
export const components = new Map<string, Component>()

/** The component an element belongs to (the nearest o:id root). */
export function closestComponent(el: Element): Component | undefined {
  const root = el.closest('[o\\:id]')
  return root === null ? undefined : components.get(root.getAttribute('o:id') ?? '')
}

/** Elements inside a component's root, excluding those of nested components. */
export function ownElements(component: Component, selector = '*'): Element[] {
  return [component.el, ...Array.from(component.el.querySelectorAll(selector))].filter(
    (el) => (el === component.el ? el.matches(selector) : el.closest('[o\\:id]') === component.el),
  )
}
