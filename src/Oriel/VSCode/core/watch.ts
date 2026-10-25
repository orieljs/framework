/** The timers a Coalescer uses: the global ones, or a test's. */
export interface Clock {
  setTimeout(run: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

const timers: Clock = {
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

interface Slot {
  timer: unknown
  running: boolean
  again: boolean
  run: () => Promise<void>
}

/**
 * Runs work once things settle: `schedule(key, run)` runs `run` `delayMs` after the last call for that key, so a burst
 * of saves (format on save, a `git checkout`) gives one run. A call while that key's run is going queues one more
 * run after it, never two at once. Each key is on its own. A run reports its own failures; one that throws doesn't
 * stop the next.
 */
export class Coalescer {
  private readonly slots = new Map<string, Slot>()

  constructor(
    private readonly delayMs: number,
    private readonly clock: Clock = timers,
  ) {}

  schedule(key: string, run: () => Promise<void>): void {
    const slot = this.slots.get(key) ?? { timer: undefined, running: false, again: false, run }
    this.slots.set(key, slot)
    slot.run = run
    if (slot.running) {
      slot.again = true
      return
    }
    this.wait(key, slot)
  }

  /** Cancels every run that hasn't started (the extension is going away). */
  dispose(): void {
    for (const slot of this.slots.values()) {
      if (slot.timer !== undefined) this.clock.clearTimeout(slot.timer)
      slot.timer = undefined
      slot.again = false
    }
    this.slots.clear()
  }

  private wait(key: string, slot: Slot): void {
    if (slot.timer !== undefined) this.clock.clearTimeout(slot.timer)
    slot.timer = this.clock.setTimeout(() => void this.fire(key, slot), this.delayMs)
  }

  private async fire(key: string, slot: Slot): Promise<void> {
    slot.timer = undefined
    slot.running = true
    try {
      await slot.run()
    } catch {
      // The run has reported it (the status bar, the output channel); the next change runs it again.
    } finally {
      slot.running = false
      if (slot.again && this.slots.get(key) === slot) {
        slot.again = false
        this.wait(key, slot)
      }
    }
  }
}
