import type { ErrorKind, OrielError } from '@orieljs/contracts'

export class UnknownLogChannelError extends Error implements OrielError {
  readonly kind: ErrorKind = 'Server'
  constructor(readonly channel: string) {
    super(`Log channel [${channel}] is not defined in config('logging.channels').`)
    this.name = 'UnknownLogChannelError'
  }
}

export class UnknownLogDriverError extends Error implements OrielError {
  readonly kind: ErrorKind = 'Server'
  constructor(readonly driver: string) {
    super(`Log driver [${driver}] is not registered.`)
    this.name = 'UnknownLogDriverError'
  }
}

export class LogChannelCycleError extends Error implements OrielError {
  readonly kind: ErrorKind = 'Server'
  constructor(readonly channel: string) {
    super(`Log channel [${channel}] includes itself.`)
    this.name = 'LogChannelCycleError'
  }
}

export class InvalidLogLevelError extends Error implements OrielError {
  readonly kind: ErrorKind = 'Server'
  constructor(readonly level: string) {
    super(`Invalid log level [${level}].`)
    this.name = 'InvalidLogLevelError'
  }
}
