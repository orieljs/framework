import { LogManager, type Application } from '@orieljs/contracts'

const recorded = new WeakMap<object, string[]>()

/**
 * Warns once about something the app's set-up lacks (a driver package a configured mailer needs): at `warning` through
 * the log when it's bound, else on the console. The warning is kept, so `oriel about` can list it again.
 */
export function warnAtBoot(app: Application, message: string): void {
  let messages = recorded.get(app)
  if (messages === undefined) recorded.set(app, (messages = []))
  if (messages.includes(message)) return
  messages.push(message)
  if (app.bound(LogManager)) app.make(LogManager).warning(message)
  else console.warn(message)
}

/** The warnings warnAtBoot() recorded for the app. */
export function bootWarnings(app: Application): readonly string[] {
  return recorded.get(app) ?? []
}
