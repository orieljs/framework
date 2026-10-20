import type { InferValidatedType, Rules } from '@orieljs/contracts'
import { HttpRequest, ValidationFactory } from '@orieljs/contracts'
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
  /** May be async, to await something first: `async rules() { const user = await request().user<User>() … }`. */
  abstract rules(): Rules | Promise<Rules>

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
   * ValidationFactory from the active container, runs authorize() first (throwing AuthorizationErrorImpl if it
   * returns false), then validates request.all() against rules()/messages()/attributes() and returns the validated
   * data (or throws the 422 ValidationError — see ValidatorImpl.validated()). The data is typed from rules(): write
   * it without a return type and with `as const` (`return { title: 'required|string' } as const`), so its rule
   * strings keep their text; a rules() typed `Rules` gives `Record<string, unknown>`.
   */
  static async validate<F extends FormRequest>(this: new () => F): Promise<ValidatedData<F>> {
    const instance = new this()
    if (!(await instance.authorize())) throw new AuthorizationErrorImpl()

    const request = inject(HttpRequest)
    const factory = inject(ValidationFactory)
    const validator = factory.make(request.all(), await instance.rules(), instance.messages(), instance.attributes())
    return validator.validated<ValidatedData<F>>()
  }
}
