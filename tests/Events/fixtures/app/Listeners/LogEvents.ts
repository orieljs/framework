import { UserRegistered } from './SendWelcomeEmail'

export class LogUserEvents {
  static listensTo = [UserRegistered, 'user.deleted']
  static ran: unknown[] = []
  handle(event: unknown) {
    LogUserEvents.ran.push(typeof event === 'string' ? event : (event as UserRegistered).name)
  }
}

/** Not a listener (no listensTo, no handle): discovery must skip this without crashing. */
export function helper(): string {
  return 'not a listener'
}
