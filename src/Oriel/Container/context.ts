import { AsyncLocalStorage } from 'node:async_hooks'
import type { Abstract, Container } from '@orieljs/contracts'
import { describe } from './describe'
import { ContainerNotAvailableError } from './errors'

const ALS_KEY = Symbol.for('oriel:container.als')
export const GLOBAL_KEY = Symbol.for('oriel:container.instance')
const BUILDING_KEY = Symbol.for('oriel:container.building')
const g = globalThis as unknown as Record<symbol, unknown>

/** One AsyncLocalStorage per process, even if @orieljs/container is installed twice. */
export const storage: AsyncLocalStorage<Container> = (g[ALS_KEY] ??= new AsyncLocalStorage<Container>()) as AsyncLocalStorage<Container>

/** Synchronous build stack. Shared through globalThis so duplicate package copies share the same stack. */
export const building = (g[BUILDING_KEY] ??= {
  keys: [] as unknown[],
  names: [] as string[],
  containers: [] as Container[],
}) as { keys: unknown[]; names: string[]; containers: Container[] }

export function currentContainer(): Container | undefined {
  return building.containers.at(-1) ?? storage.getStore() ?? (g[GLOBAL_KEY] as Container | undefined)
}

export function inject<T>(abstract: Abstract<T>): T {
  const container = currentContainer()
  if (!container) throw new ContainerNotAvailableError(describe(abstract))
  return container.make(abstract)
}
