import { QueueManager } from '@orieljs/contracts'
import { facade } from '@orieljs/support'

/** `Queue.push(job)`, `Queue.connection('redis').size()`, … on the bound QueueManager. */
export const Queue = facade(QueueManager)
