import type { InferValidatedType, Rules, Validator } from '@orieljs/contracts'
import { HttpRequest, VALIDATED_INPUT, ValidationFactory } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { AuthorizationErrorImpl } from './errors'

/** The data a FormRequest's validate() returns, typed from its rules(). */
type ValidatedData<F extends FormRequest> = InferValidatedType<Awaited<ReturnType<F['rules']>>>

/**
 * Mirrors Illuminate\Foundation\Http\FormRequest, minus dependency injection by type (Oriel resolves the current
 * request and the ValidationFactory through inject(), never through constructor parameters — see spec §3 rule 5).
 * A subclass only has to implement rules(); authorize()/messages()/attributes() default to Laravel's own defaults.
 */
export abstract class FormRequest {
  /** Laravel's `$stopOnFirstFailure`: once a field has failed, the others aren't validated. */
  protected stopOnFirstFailure = false

  /** May be async, to await something first: `async rules() { const user = await request().user<User>() … }`. */
  abstract rules(): Rules | Promise<Rules>

  /** Runs first, before authorize() and the rules: change the input here, with `request().merge()`. */
  protected prepareForValidation(): void | Promise<void> {}

  /** Callbacks that run once the rules have (whether they passed or not); each may add failures with `fail()`. */
  protected after(): Array<(validator: Validator) => void | Promise<void>> {
    return []
  }

  authorize(): boolean | Promise<boolean> {
    return true
  }

  messages(): Record<string, string> {
    return {}
  }

  attributes(): Record<string, string> {
    return {}
  }

  /**
   * `const data = await StorePostRequest.validate()` (spec §4.3). Resolves the current request and the
   * ValidationFactory from the active container, runs prepareForValidation(), then authorize() (throwing
   * AuthorizationErrorImpl if it returns false), then validates request.all() against rules()/messages()/attributes(),
   * with stopOnFirstFailure and the after() callbacks, and returns the validated data (or throws the 422
   * ValidationError — see ValidatorImpl.validated()); `request().safe()` reads it afterwards. The data is typed from
   * rules(): write it without a return type and with `as const` (`return { title: 'required|string' } as const`), so
   * its rule strings keep their text; a rules() typed `Rules` gives `Record<string, unknown>`.
   */
  static async validate<F extends FormRequest>(this: new () => F): Promise<ValidatedData<F>> {
    const instance = new this()
    await instance.prepareForValidation()
    if (!(await instance.authorize())) throw new AuthorizationErrorImpl()

    const request = inject(HttpRequest)
    const factory = inject(ValidationFactory)
    const validator = factory.make(request.all(), await instance.rules(), instance.messages(), instance.attributes())
    validator.stopOnFirstFailure(instance.stopOnFirstFailure)
    for (const callback of instance.after()) validator.after(callback)
    const data = await validator.validated<ValidatedData<F>>()
    ;(request as unknown as Record<symbol, unknown>)[VALIDATED_INPUT] = data
    return data
  }
}
