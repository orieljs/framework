import { BusDispatcher } from '@orieljs/contracts'
import { facade } from '@orieljs/support'

/** `Bus.dispatch(job)`, `Bus.chain([...]).dispatch()`, `Bus.batch([...]).then(job).dispatch()`, `Bus.findBatch(id)`. */
export const Bus = facade(BusDispatcher)
