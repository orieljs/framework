import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Coalescer } from '../../src/Oriel/VSCode/core/watch'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('Coalescer', () => {
  test('ten calls in 50 ms run once, a pause after the last', async () => {
    const coalescer = new Coalescer(300)
    let runs = 0
    for (let i = 0; i < 10; i++) {
      coalescer.schedule('types', async () => void runs++)
      await vi.advanceTimersByTimeAsync(5)
    }
    // 5 ms have passed since the last call: 299 in all.
    await vi.advanceTimersByTimeAsync(294)
    expect(runs).toBe(0)
    await vi.advanceTimersByTimeAsync(10)
    expect(runs).toBe(1)
  })

  test('a call during a run gives exactly one more run after it, never two at once', async () => {
    const coalescer = new Coalescer(300)
    const finish: Array<() => void> = []
    let runs = 0
    let running = 0
    let most = 0
    const run = () =>
      new Promise<void>((resolve) => {
        runs++
        most = Math.max(most, ++running)
        finish.push(() => {
          running--
          resolve()
        })
      })
    coalescer.schedule('info', run)
    await vi.advanceTimersByTimeAsync(300)
    expect(runs).toBe(1)
    coalescer.schedule('info', run)
    coalescer.schedule('info', run)
    await vi.advanceTimersByTimeAsync(1000)
    expect(runs).toBe(1)
    finish.shift()!()
    await vi.advanceTimersByTimeAsync(300)
    expect(runs).toBe(2)
    finish.shift()!()
    await vi.advanceTimersByTimeAsync(1000)
    expect(runs).toBe(2)
    expect(most).toBe(1)
  })

  test('two keys run on their own', async () => {
    const coalescer = new Coalescer(300)
    const ran: string[] = []
    coalescer.schedule('route:types', async () => void ran.push('route:types'))
    await vi.advanceTimersByTimeAsync(200)
    coalescer.schedule('inertia:types', async () => void ran.push('inertia:types'))
    await vi.advanceTimersByTimeAsync(100)
    expect(ran).toEqual(['route:types'])
    await vi.advanceTimersByTimeAsync(200)
    expect(ran).toEqual(['route:types', 'inertia:types'])
  })

  test('a failed run does not stop the next one; dispose() cancels what is pending', async () => {
    const coalescer = new Coalescer(300)
    let runs = 0
    coalescer.schedule('info', async () => {
      runs++
      throw new Error('the app failed to boot')
    })
    await vi.advanceTimersByTimeAsync(300)
    coalescer.schedule('info', async () => void runs++)
    await vi.advanceTimersByTimeAsync(300)
    expect(runs).toBe(2)
    coalescer.schedule('info', async () => void runs++)
    coalescer.dispose()
    await vi.advanceTimersByTimeAsync(1000)
    expect(runs).toBe(2)
  })
})
