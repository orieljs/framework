import type { Job, ShouldQueue } from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

test('ShouldQueue asks for a marker that survives compilation', () => {
  expectTypeOf<ShouldQueue['shouldQueue']>().toEqualTypeOf<true>()
  class Queued implements ShouldQueue {
    readonly shouldQueue = true
  }
  expectTypeOf<Queued>().toMatchTypeOf<ShouldQueue>()
  // A class that only says `implements ShouldQueue` no longer compiles: the marker is required.
  // @ts-expect-error Property 'shouldQueue' is missing
  class Forgotten implements ShouldQueue {}
  void Forgotten
  // A mutable `shouldQueue = true` widens to boolean, which isn't the literal `true`.
  expectTypeOf<{ shouldQueue: boolean }>().not.toMatchTypeOf<ShouldQueue>()
})

test('jobs may carry it, and need not', () => {
  expectTypeOf<Job['shouldQueue']>().toEqualTypeOf<true | undefined>()
  expectTypeOf<{ handle(): void }>().toMatchTypeOf<Job>()
})
