import type { OrielError } from '@orieljs/contracts'

export class UnknownMailerError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'UnknownMailerError'
  constructor(name: string) {
    super(`Mailer [${name}] is not configured. Add it to config('mail.mailers').`)
  }
}

export class UnknownMailTransportError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'UnknownMailTransportError'
  constructor(transport: string) {
    super(`Mail transport [${transport}] is not supported. Register it first with MailManager.extend().`)
  }
}

export class MissingRecipientError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'MissingRecipientError'
  constructor() {
    super('Cannot send mail: no recipients. Set envelope().to, or call Mail.to(...).send(mailable).')
  }
}

export class MailQueueUnavailableError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'MailQueueUnavailableError'
  constructor() {
    super('Queueing mail requires the Bus component. Register BusDispatcher, or call send() instead of queue()/later().')
  }
}

export class ViewFactoryUnavailableError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'ViewFactoryUnavailableError'
  constructor(view: string) {
    super(`Cannot render the [${view}] mail view: the View component isn't registered (ViewFactory is unbound).`)
  }
}

export class AllMailersFailedError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'AllMailersFailedError'
  constructor(
    readonly mailers: string[],
    readonly causes: unknown[],
  ) {
    super(`All failover mailers failed: ${mailers.join(', ')}. Last error: ${String(causes.at(-1))}`, {
      cause: causes.at(-1),
    })
  }
}
