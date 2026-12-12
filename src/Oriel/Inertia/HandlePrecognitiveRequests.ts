import { ExceptionHandler, ValidationFactory, type Container, type HttpRequest, type Middleware, type Next, type OrielError, type RuleCallback, type Rules, type Validator } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { HttpResponse } from '@orieljs/support'
import { rebuild } from './context'
import { InertiaError } from './errors'

/** The requests a HandlePrecognitiveRequests middleware is answering precognitively. */
const precognitive = new WeakSet<HttpRequest>()

/** Laravel's $request->isPrecognitive(): this request only asks whether its data would pass (a `precognitive` route). */
export function isPrecognitive(request: HttpRequest): boolean {
  return precognitive.has(request)
}

/** What passing validation throws in a precognitive request: Laravel's abort(204, ['Precognition-Success' => 'true']). */
export class PrecognitionPassed extends Error implements OrielError {
  readonly kind = 'Http' as const
  readonly status = 204
  override readonly name = 'PrecognitionPassed'

  constructor() {
    super('The precognitive request passed validation.')
  }

  toResponse(): HttpResponse {
    return new HttpResponse(null, { status: 204, headers: { 'Precognition-Success': 'true' } })
  }
}

/** A validator whose passing stops the action: the precognitive request has its answer. */
class PrecognitiveValidator<R extends Rules = Rules> implements Validator<R> {
  constructor(
    private readonly validator: Validator<R>,
    private readonly reached: () => void,
  ) {}

  async passes(): Promise<boolean> {
    this.reached()
    if (await this.validator.passes()) throw new PrecognitionPassed()
    return false
  }

  async fails(): Promise<boolean> {
    return !(await this.passes())
  }

  async validated<T = Record<string, unknown>>(): Promise<T> {
    this.reached()
    await this.validator.validated<T>()
    throw new PrecognitionPassed()
  }

  async safe(): Promise<never> {
    this.reached()
    await this.validator.validated()
    throw new PrecognitionPassed()
  }

  stopOnFirstFailure(stop = true): this {
    this.validator.stopOnFirstFailure(stop)
    return this
  }

  errors() {
    return this.validator.errors()
  }

  fail(field: string, message: string): void {
    this.validator.fail(field, message)
  }

  after(callback: (validator: Validator) => void | Promise<void>): this {
    this.validator.after(callback)
    return this
  }
}

/**
 * Laravel 12's shouldValidatePrecognitiveAttribute(): whether a Precognition-Validate-Only field matches the rule's
 * attribute, as written. A `*` in the field is one segment (`items.*.name` matches `items.0.name` and `items.*.name`);
 * a concrete field doesn't match a wildcard rule.
 */
function shouldValidate(attribute: string, fields: readonly string[]): boolean {
  return fields.some((field) => {
    const pattern = field
      .split('*')
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('[^.]+')
    return new RegExp(`^${pattern}$`).test(attribute)
  })
}

/** The ValidationFactory of a precognitive request: Precognition-Validate-Only's fields only, and validators that stop. */
class PrecognitiveValidationFactory implements ValidationFactory {
  reached = false

  constructor(
    private readonly factory: ValidationFactory,
    private readonly only: readonly string[] | undefined,
  ) {}

  make<const R extends Rules>(data: Record<string, unknown>, rules: R, messages?: Record<string, string>, attributes?: Record<string, string>): Validator<R> {
    // Laravel 12's filterPrecognitiveRules(): the rules whose attribute, as written, a named field matches.
    const only = this.only
    const filtered = only === undefined ? rules : (Object.fromEntries(Object.entries(rules).filter(([attribute]) => shouldValidate(attribute, only))) as R)
    return new PrecognitiveValidator(this.factory.make(data, filtered, messages, attributes), () => {
      this.reached = true
    })
  }

  extend(name: string, callback: RuleCallback, message?: string): void {
    this.factory.extend(name, callback, message)
  }
}

/** `Vary` with `name` added to what it already lists. */
function vary(response: HttpResponse, name: string): HttpResponse {
  const current = (response.headers.get('Vary') ?? '').split(',').map((value) => value.trim()).filter((value) => value !== '')
  return current.includes(name) ? response : rebuild(response, { headers: { Vary: [...current, name].join(', ') } })
}

/**
 * A thrown error as the response the request scope's ExceptionHandler renders, reported first: Laravel's
 * Routing\Pipeline::handleException, which renders it before the middleware adds its headers. Without a handler it is
 * rethrown.
 */
async function render(scope: Container | undefined, request: HttpRequest, error: unknown): Promise<HttpResponse> {
  if (scope === undefined || !scope.bound(ExceptionHandler)) throw error
  const handler = scope.make(ExceptionHandler)
  await handler.report(error)
  return HttpResponse.from(await handler.render(request, error))
}

/**
 * Laravel's HandlePrecognitiveRequests (the `precognitive` alias): a request with `Precognition: true` (Inertia's
 * `useForm().validate()`, `<Form validate>`, laravel-precognition) runs the route's action only up to its validation.
 * Passing answers 204 with `Precognition-Success: true`; failing, the usual 422 with the errors; and nothing after the
 * validation runs. `Precognition-Validate-Only: name,email` checks those fields only. Every response varies on
 * `Precognition`, an error's too: the middleware renders what is thrown through it before adding its headers.
 *
 * Oriel validates inside the action (`await StoreUserRequest.validate()`, `request().validate({…})`), where Laravel
 * resolves the FormRequest before calling it, so a precognitive route must validate before it changes anything: what
 * comes before the validation runs. An action that answers a success without validating is an error (a 500) on any
 * method but GET and HEAD, which answer 204 as Laravel does; a redirect or an error goes through as it is.
 */
export class HandlePrecognitiveRequests implements Middleware {
  async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    const scope = currentContainer()
    if (request.header('Precognition') !== 'true') {
      return vary(await next(request).catch((error: unknown) => render(scope, request, error)), 'Precognition')
    }
    if (scope === undefined) throw new InertiaError('A precognitive request needs its request scope.')
    const header = request.header('Precognition-Validate-Only')
    const only = header === undefined ? undefined : header.split(',').map((field) => field.trim()).filter((field) => field !== '')
    const factory = new PrecognitiveValidationFactory(scope.make(ValidationFactory), only)
    scope.instance(ValidationFactory, factory)
    precognitive.add(request)
    let response: HttpResponse
    try {
      response = await next(request)
      // A redirect (a middleware's, as `guest` sends) or an error goes through: only a success must have validated.
      if (!factory.reached && response.status < 300) {
        if (!['GET', 'HEAD'].includes(request.method())) {
          throw new InertiaError(
            `The precognitive ${request.method()} /${request.path().replace(/^\/+/, '')} request reached the end of its action without validating: a precognitive route must validate (a FormRequest or request().validate()) before it changes anything.`,
          )
        }
        response = HttpResponse.from(new PrecognitionPassed().toResponse())
      }
    } catch (error) {
      response = await render(scope, request, error)
    }
    return vary(rebuild(response, { headers: { Precognition: 'true' } }), 'Precognition')
  }
}
