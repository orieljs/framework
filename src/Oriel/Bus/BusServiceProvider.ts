import { BusDispatcher } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { Dispatcher } from './Dispatcher'

interface FlushesAfterResponse {
  flushAfterResponse?(): Promise<void>
}

export class BusServiceProvider extends ServiceProvider {
  override register(): void {
    this.app.singleton(BusDispatcher, (container) => new Dispatcher(container))
  }

  /** One terminating callback runs the jobs deferred with dispatchAfterResponse() (Http terminates after each response). */
  override boot(): void {
    this.app.terminating(async () => {
      if (!this.app.resolved(BusDispatcher)) return
      await (this.app.make(BusDispatcher) as FlushesAfterResponse).flushAfterResponse?.()
    })
  }
}
