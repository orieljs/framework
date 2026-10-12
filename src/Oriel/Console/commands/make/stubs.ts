export const CONTROLLER_STUB = `import { Controller } from '{{ controllerImport }}'

export class {{ class }} extends Controller {
  //
}
`

export const CONTROLLER_STUB_RESOURCE = `import { Controller } from '{{ controllerImport }}'

export class {{ class }} extends Controller {
  async index() {
    //
  }

  async create() {
    //
  }

  async store() {
    //
  }

  async show({{ variable }}: unknown) {
    //
  }

  async edit({{ variable }}: unknown) {
    //
  }

  async update({{ variable }}: unknown) {
    //
  }

  async destroy({{ variable }}: unknown) {
    //
  }
}
`

export const CONTROLLER_STUB_API = `import { Controller } from '{{ controllerImport }}'

export class {{ class }} extends Controller {
  async index() {
    //
  }

  async store() {
    //
  }

  async show({{ variable }}: unknown) {
    //
  }

  async update({{ variable }}: unknown) {
    //
  }

  async destroy({{ variable }}: unknown) {
    //
  }
}
`

export const MODEL_STUB = `import { Model } from '@orieljs/framework'

export class {{ class }} extends Model {
  protected override fillable: string[] = []
}
`

export const MIDDLEWARE_STUB = `import type { HttpRequest, Middleware, Next } from '@orieljs/framework/contracts'

export class {{ class }} implements Middleware {
  async handle(request: HttpRequest, next: Next): Promise<Response> {
    return next(request)
  }
}
`

/** FormRequest.rules() is abstract; authorize() overrides its concrete default, so only it keeps `override`. */
export const REQUEST_STUB = `import { FormRequest } from '@orieljs/framework'

export class {{ class }} extends FormRequest {
  override authorize(): boolean {
    return true
  }

  rules(): Record<string, string> {
    return {}
  }
}
`

/** Command's signature/handle are abstract; description overrides its concrete default, so only it keeps `override`. */
export const COMMAND_STUB = `import { Command } from '@orieljs/framework'

export class {{ class }} extends Command {
  readonly signature = '{{ signature }}'
  override description = ''

  async handle(): Promise<number | void> {
    //
  }
}
`

export const EVENT_STUB = `export class {{ class }} {
  constructor() {}
}
`

/** Events' listener discovery finds a listener in app/Listeners by its static listensTo. */
export const LISTENER_STUB = `import { {{ event }} } from '{{ eventImport }}'

export class {{ class }} {
  static listensTo = {{ event }}

  async handle(_event: {{ event }}): Promise<void> {
    //
  }
}
`

export const LISTENER_STUB_PLAIN = `export class {{ class }} {
  // Name the event class (or event name) this listener handles, so app/Listeners discovery registers it:
  // static listensTo = OrderShipped

  async handle(_event: unknown): Promise<void> {
    //
  }
}
`

/** make:listener --queued: ShouldQueue's marker, so the event's dispatch queues the listener (Laravel's queued stub). */
export const LISTENER_STUB_QUEUED = `import { {{ event }} } from '{{ eventImport }}'
import type { ShouldQueue } from '@orieljs/framework/contracts'

export class {{ class }} implements ShouldQueue {
  static listensTo = {{ event }}

  /** Run by the queue worker (node oriel queue:work): remove this line and \`implements ShouldQueue\` to run it right away. */
  readonly shouldQueue = true

  async handle(_event: {{ event }}): Promise<void> {
    //
  }
}
`

export const LISTENER_STUB_QUEUED_PLAIN = `import type { ShouldQueue } from '@orieljs/framework/contracts'

export class {{ class }} implements ShouldQueue {
  // Name the event class (or event name) this listener handles, so app/Listeners discovery registers it:
  // static listensTo = OrderShipped

  /** Run by the queue worker (node oriel queue:work): remove this line and \`implements ShouldQueue\` to run it right away. */
  readonly shouldQueue = true

  async handle(_event: unknown): Promise<void> {
    //
  }
}
`

/** Queueable carries Bus's shouldQueue marker, so dispatch() queues the job (Laravel's ShouldQueue job). */
export const JOB_STUB = `import { Queueable } from '@orieljs/framework'

export class {{ class }} extends Queueable {
  async handle(): Promise<void> {
    //
  }
}
`

/** make:job --sync: Dispatchable gives the dispatch() statics without queueing. */
export const JOB_STUB_SYNC = `import { Dispatchable } from '@orieljs/framework'

export class {{ class }} extends Dispatchable {
  async handle(): Promise<void> {
    //
  }
}
`

/** make:mail writes a queued mailable (ShouldQueue's marker), as most mail is better sent by the worker. */
export const MAIL_STUB = `import { Mailable } from '@orieljs/framework'
import type { Content, Envelope, ShouldQueue } from '@orieljs/framework/contracts'

export class {{ class }} extends Mailable implements ShouldQueue {
  /** Sent by the queue worker (node oriel queue:work): remove this line and \`implements ShouldQueue\` to send it right away. */
  readonly shouldQueue = true

  override async envelope(): Promise<Envelope> {
    return { subject: '{{ subject }}' }
  }

  override async content(): Promise<Content> {
    return { view: '{{ view }}' }
  }
}
`

/** make:notification writes a queued notification (ShouldQueue's marker), like make:mail. */
export const NOTIFICATION_STUB = `import { MailMessage, Notification } from '@orieljs/framework'
import type { Notifiable, ShouldQueue } from '@orieljs/framework/contracts'

export class {{ class }} extends Notification implements ShouldQueue {
  /** Sent by the queue worker (node oriel queue:work): remove this line and \`implements ShouldQueue\` to send it right away. */
  readonly shouldQueue = true

  via(_notifiable: Notifiable): string[] {
    return ['mail']
  }

  toMail(_notifiable: Notifiable): MailMessage {
    return new MailMessage()
      .line('The introduction to the notification.')
      .action('Notification Action', '/')
      .line('Thank you for using our application!')
  }

  toArray(_notifiable: Notifiable): Record<string, unknown> {
    return {}
  }
}
`

export const POLICY_STUB = `export class {{ class }} {
  view(_user: unknown, _model: unknown): boolean {
    return true
  }

  create(_user: unknown): boolean {
    return true
  }

  update(_user: unknown, _model: unknown): boolean {
    return true
  }

  delete(_user: unknown, _model: unknown): boolean {
    return true
  }
}
`

export const PROVIDER_STUB = `import { ServiceProvider } from '@orieljs/framework'

export class {{ class }} extends ServiceProvider {
  override register(): void {
    //
  }

  override boot(): void {
    //
  }
}
`

/** Database's db:seed loads the default export and requires a Seeder subclass. */
export const SEEDER_STUB = `import { Seeder } from '@orieljs/framework'

export default class {{ class }} extends Seeder {
  async run(): Promise<void> {
    //
  }
}
`

/** Database's factory discovery registers exported Factory subclasses; \`model\` is abstract on the base. */
export const FACTORY_STUB = `import { Factory } from '@orieljs/framework'
import { {{ model }} } from '{{ modelImport }}'

export default class {{ class }} extends Factory<{{ model }}> {
  model = {{ model }}

  definition() {
    return {
      //
    }
  }
}
`

export const RULE_STUB = `import type { ValidationRule } from '@orieljs/framework/contracts'

export class {{ class }} implements ValidationRule {
  validate(_attribute: string, _value: unknown, _fail: (message: string) => void): void {
    //
  }
}
`

/** Database calls get(model, key, value, attributes) and set(model, key, value, attributes) (CastsAttributes). */
export const CAST_STUB = `import type { CastsAttributes } from '@orieljs/framework'

export class {{ class }} implements CastsAttributes {
  get(_model: object, _key: string, value: unknown, _attributes: Record<string, unknown>): unknown {
    return value
  }

  set(_model: object, _key: string, value: unknown, _attributes: Record<string, unknown>): unknown {
    return value
  }
}
`

export const RESOURCE_STUB = `export class {{ class }} {
  constructor(private readonly resource: unknown) {}

  toArray(): Record<string, unknown> {
    return { ...(this.resource as Record<string, unknown>) }
  }
}
`

export const RESOURCE_COLLECTION_STUB = `export class {{ class }} {
  constructor(private readonly resource: unknown[]) {}

  toArray(): unknown[] {
    return this.resource
  }
}
`

export const TEST_STUB = `import { describe, expect, test } from 'vitest'

describe('{{ class }}', () => {
  test('example', () => {
    expect(true).toBe(true)
  })
})
`

export const OBSERVER_STUB = `export class {{ class }} {
  created(_model: unknown): void {
    //
  }

  updated(_model: unknown): void {
    //
  }

  deleted(_model: unknown): void {
    //
  }
}
`
