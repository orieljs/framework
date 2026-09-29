import type { Job, PendingChain as PendingChainContract } from '@orieljs/contracts'
import type { Dispatcher } from './Dispatcher'
import { CHAIN, setSymbol, type ChainSpec } from './symbols'

/** Bus.chain([...]): the first job is queued carrying the rest; each link queues the next one when it succeeds. */
export class PendingChain implements PendingChainContract {
  private connection: string | undefined
  private queue: string | undefined
  private readonly catchCallbacks: Job[] = []

  constructor(
    private readonly dispatcher: Dispatcher,
    private readonly jobs: Job[],
  ) {}

  onConnection(connection: string): this {
    this.connection = connection
    return this
  }

  onQueue(queue: string): this {
    this.queue = queue
    return this
  }

  /** A job dispatched when any job in the chain fails for good. */
  catch(job: Job): this {
    this.catchCallbacks.push(job)
    return this
  }

  async dispatch(): Promise<void> {
    const [first, ...rest] = this.jobs
    if (first === undefined) return
    if (this.connection !== undefined) first.connection = this.connection
    if (this.queue !== undefined) first.queue = this.queue
    const spec: ChainSpec = { jobs: rest, catch: this.catchCallbacks }
    if (this.connection !== undefined) spec.connection = this.connection
    if (this.queue !== undefined) spec.queue = this.queue
    setSymbol(first, CHAIN, spec)
    await this.dispatcher.dispatchToQueue(first)
  }
}
