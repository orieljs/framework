import { BaseLogger } from './BaseLogger'

/** The `null` channel: discards every entry (Laravel's `NullHandler`). */
export class NullLogger extends BaseLogger {
  protected write(): void {
    // Intentionally does nothing.
  }
}
