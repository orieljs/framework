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

/**
 * make:controller --model (Laravel's controller.model.stub): the resource actions take the model, which route model
 * binding resolves from the parameter's name. With --requests, store() and update() validate with the generated
 * form requests ({{ requestImports }}, {{ storeValidated }} and {{ updateValidated }} are empty without it).
 */
export const CONTROLLER_STUB_MODEL = `import type { {{ model }} } from '{{ modelImport }}'
{{ requestImports }}import { Controller } from '{{ controllerImport }}'

export class {{ class }} extends Controller {
  /** Display a listing of the resource. */
  async index() {
    //
  }

  /** Show the form for creating a new resource. */
  async create() {
    //
  }

  /** Store a newly created resource in storage. */
  async store() {
{{ storeValidated }}    //
  }

  /** Display the specified resource. */
  async show({{ modelVariable }}: {{ model }}) {
    //
  }

  /** Show the form for editing the specified resource. */
  async edit({{ modelVariable }}: {{ model }}) {
    //
  }

  /** Update the specified resource in storage. */
  async update({{ modelVariable }}: {{ model }}) {
{{ updateValidated }}    //
  }

  /** Remove the specified resource from storage. */
  async destroy({{ modelVariable }}: {{ model }}) {
    //
  }
}
`

/** make:controller --model --api (Laravel's controller.model.api.stub): no create() or edit(). */
export const CONTROLLER_STUB_MODEL_API = `import type { {{ model }} } from '{{ modelImport }}'
{{ requestImports }}import { Controller } from '{{ controllerImport }}'

export class {{ class }} extends Controller {
  /** Display a listing of the resource. */
  async index() {
    //
  }

  /** Store a newly created resource in storage. */
  async store() {
{{ storeValidated }}    //
  }

  /** Display the specified resource. */
  async show({{ modelVariable }}: {{ model }}) {
    //
  }

  /** Update the specified resource in storage. */
  async update({{ modelVariable }}: {{ model }}) {
{{ updateValidated }}    //
  }

  /** Remove the specified resource from storage. */
  async destroy({{ modelVariable }}: {{ model }}) {
    //
  }
}
`

/** make:controller --invokable (Laravel's controller.invokable.stub): route it with Route.get('/x', {{ class }}). */
export const CONTROLLER_STUB_INVOKABLE = `import { Controller } from '{{ controllerImport }}'

export class {{ class }} extends Controller {
  /** Handle the incoming request. */
  async __invoke() {
    //
  }
}
`

export const MODEL_STUB = `import { Model } from '@orieljs/framework'

export class {{ class }} extends Model {
  protected override fillable: string[] = []
}
`

/** make:model -f (or -a): the model declares its factory's type, as Laravel's `use HasFactory` with its @use tag. */
export const MODEL_STUB_FACTORY = `import { Model, type HasFactory } from '@orieljs/framework'
import type {{ factory }} from '{{ factoryImport }}'

export class {{ class }} extends Model {
  declare static factory: HasFactory<{{ factory }}>

  protected override fillable: string[] = []
}
`

export const MIDDLEWARE_STUB = `import type { HttpRequest, HttpResponse, Middleware, Next } from '@orieljs/framework/contracts'

export class {{ class }} implements Middleware {
  async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    return next(request)
  }
}
`

/**
 * FormRequest.rules() is abstract; authorize() overrides its concrete default, so only it keeps `override`. rules()
 * has no return type and returns its rules `as const`, so validate() can type the data from them.
 */
export const REQUEST_STUB = `import { FormRequest } from '@orieljs/framework'

export class {{ class }} extends FormRequest {
  override authorize(): boolean {
    return true
  }

  /** Get the validation rules that apply to the request. */
  rules() {
    return {} as const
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

/** The view make:mail writes for its mailable (Laravel's view.stub): a TSX component rendered by the View layer. */
export const MAIL_VIEW_STUB = `/** The {{ class }} mail's HTML. The mailable's \`with\` data arrives as props. */
export default function {{ class }}() {
  return (
    <div>
      <p>The body of your message.</p>
    </div>
  )
}
`

/** make:notification writes a queued notification (ShouldQueue's marker), like make:mail. */
export const NOTIFICATION_STUB = `import { MailMessage, Notification, url } from '@orieljs/framework'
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
      .action('Notification Action', url('/'))
      .line('Thank you for using our application!')
  }

  toArray(_notifiable: Notifiable): Record<string, unknown> {
    return {}
  }
}
`

/**
 * make:policy --model (Laravel's policy.stub): every ability of a resource, typed with the app's User and the model,
 * denying until it is written. {{ imports }} is one line when the model is the User model itself.
 */
export const POLICY_STUB_MODEL = `{{ imports }}
export class {{ class }} {
  /** Determine whether the user can view any models. */
  viewAny(_user: User): boolean {
    return false
  }

  /** Determine whether the user can view the model. */
  view(_user: User, _{{ modelVariable }}: {{ model }}): boolean {
    return false
  }

  /** Determine whether the user can create models. */
  create(_user: User): boolean {
    return false
  }

  /** Determine whether the user can update the model. */
  update(_user: User, _{{ modelVariable }}: {{ model }}): boolean {
    return false
  }

  /** Determine whether the user can delete the model. */
  delete(_user: User, _{{ modelVariable }}: {{ model }}): boolean {
    return false
  }

  /** Determine whether the user can restore the model. */
  restore(_user: User, _{{ modelVariable }}: {{ model }}): boolean {
    return false
  }

  /** Determine whether the user can permanently delete the model. */
  forceDelete(_user: User, _{{ modelVariable }}: {{ model }}): boolean {
    return false
  }
}
`

/** Laravel's policy.plain.stub: no methods, so a discovered policy allows nothing until you write them. */
export const POLICY_STUB = `export class {{ class }} {
  //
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

export const RESOURCE_STUB = `import { JsonResource } from '@orieljs/framework'
import type { HttpRequest } from '@orieljs/framework/contracts'

export class {{ class }} extends JsonResource {
  /** Transform the resource into an array. */
  override toArray(request: HttpRequest) {
    return super.toArray(request)
  }
}
`

export const RESOURCE_COLLECTION_STUB = `import { ResourceCollection } from '@orieljs/framework'
import type { HttpRequest } from '@orieljs/framework/contracts'

export class {{ class }} extends ResourceCollection {
  /** Transform the resource collection into an array. */
  override toArray(request: HttpRequest) {
    return super.toArray(request)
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
