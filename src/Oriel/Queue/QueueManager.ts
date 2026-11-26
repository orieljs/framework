import {
  ConfigRepository,
  DatabaseManager,
  EventDispatcher,
  type QueueJobEvent,
  type QueueJobFailedEvent,
  type Container,
  type Job,
  type Queue,
  type QueueJob,
  type QueueManager as QueueManagerContract,
  type QueuePayload,
} from '@orieljs/contracts'
import { UnknownQueueConnectionError, UnknownQueueDriverError } from './errors'
import { JobFailed, JobProcessed, JobProcessing } from './events'
import { optionalString } from './payload'
import { DatabaseQueue } from './queues/DatabaseQueue'
import { NullQueue } from './queues/NullQueue'
import { makeRedisClient, RedisQueue, resolveRedisConfig, type RedisConnectionConfig } from './queues/RedisQueue'
import { SyncQueue } from './queues/SyncQueue'

export type ConnectionConfig = Record<string, unknown>
type Driver = (config: ConnectionConfig, name: string) => Queue

const number = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback)

interface Named {
  setConnectionName?(name: string): unknown
  setDispatchAfterCommit?(value: boolean): unknown
  disconnect?(): Promise<void>
}

/** Laravel's QueueManager: builds connections from `queue.connections`, caches them, delegates to the default. */
export class QueueManager implements QueueManagerContract {
  private readonly connections = new Map<string, Queue>()
  private readonly drivers = new Map<string, Driver>()

  constructor(private readonly container: Container) {
    this.drivers.set('sync', (config) => new SyncQueue(container, optionalString(config.queue) || 'default'))
    this.drivers.set('null', (config) => new NullQueue(container, optionalString(config.queue) || 'default'))
    this.drivers.set(
      'database',
      (config) =>
        new DatabaseQueue(container, () => container.make(DatabaseManager).connection(optionalString(config.connection) || undefined), {
          table: optionalString(config.table) || 'jobs',
          queue: optionalString(config.queue) || 'default',
          retryAfter: number(config.retry_after, 90),
        }),
    )
    this.drivers.set(
      'redis',
      (config) =>
        new RedisQueue(container, () => makeRedisClient(resolveRedisConfig(config as RedisConnectionConfig, this.config())), {
          queue: optionalString(config.queue) || 'default',
          retryAfter: number(config.retry_after, 90),
        }),
    )
  }

  connection(name?: string): Queue {
    const connectionName = name ?? this.getDefaultDriver()
    let queue = this.connections.get(connectionName)
    if (!queue) {
      queue = this.resolve(connectionName)
      this.connections.set(connectionName, queue)
    }
    return queue
  }

  /**
   * Registers a custom driver (`queue.connections.<name>.driver`). The driver's `pop()` must return instances of the
   * exported `BaseJob` subclasses (or subclasses of `BaseJob`): the Worker relies on their methods.
   */
  extend(driver: string, factory: (config: ConnectionConfig) => Queue): void {
    this.drivers.set(driver, factory)
  }

  before(callback: (event: QueueJobEvent) => unknown): void {
    this.container.make(EventDispatcher).listen(JobProcessing, callback)
  }

  after(callback: (event: QueueJobEvent) => unknown): void {
    this.container.make(EventDispatcher).listen(JobProcessed, callback)
  }

  failing(callback: (event: QueueJobFailedEvent) => unknown): void {
    this.container.make(EventDispatcher).listen(JobFailed, callback)
  }

  getDefaultDriver(): string {
    return optionalString(this.config().get('queue.default')) || 'sync'
  }

  setDefaultDriver(name: string): void {
    this.config().set('queue.default', name)
  }

  getConnectionConfig(name: string): ConnectionConfig | undefined {
    return this.config().get<ConnectionConfig | undefined>(`queue.connections.${name}`)
  }

  /** Whether the connection has been built already. */
  connected(name?: string): boolean {
    return this.connections.has(name ?? this.getDefaultDriver())
  }

  /** Disconnects and forgets one connection (default: the default one). */
  async disconnect(name?: string): Promise<void> {
    const connectionName = name ?? this.getDefaultDriver()
    const queue = this.connections.get(connectionName) as (Queue & Named) | undefined
    this.connections.delete(connectionName)
    await queue?.disconnect?.()
  }

  /** Disconnects every built connection. */
  async disconnectAll(): Promise<void> {
    for (const name of [...this.connections.keys()]) await this.disconnect(name)
  }

  push(job: Job, queue?: string): Promise<string> {
    return this.connection().push(job, queue)
  }

  later(delaySeconds: number, job: Job, queue?: string): Promise<string> {
    return this.connection().later(delaySeconds, job, queue)
  }

  pushRaw(payload: QueuePayload, queue?: string, delaySeconds?: number): Promise<string> {
    return this.connection().pushRaw(payload, queue, delaySeconds)
  }

  pop(queue?: string): Promise<QueueJob | undefined> {
    return this.connection().pop(queue)
  }

  size(queue?: string): Promise<number> {
    return this.connection().size(queue)
  }

  clear(queue?: string): Promise<number> {
    return this.connection().clear(queue)
  }

  private resolve(name: string): Queue {
    const config = this.getConnectionConfig(name)
    if (!config) throw new UnknownQueueConnectionError(name)
    const driverName = optionalString(config.driver) || ''
    const driver = this.drivers.get(driverName)
    if (!driver) throw new UnknownQueueDriverError(driverName)
    const queue = driver(config, name) as Queue & Named
    queue.setConnectionName?.(name)
    queue.setDispatchAfterCommit?.(config.after_commit === true)
    return queue
  }

  private config(): ConfigRepository {
    return this.container.make(ConfigRepository)
  }
}
