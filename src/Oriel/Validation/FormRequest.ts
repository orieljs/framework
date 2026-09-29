import type { Rules } from '@orieljs/contracts'
import { HttpRequest, ValidationFactory } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { AuthorizationErrorImpl } from './errors'

/**
 * Mirrors Illuminate\Foundation\Http\FormRequest, minus dependency injection by type (Oriel resolves the current
 * request and the ValidationFactory through inject(), never through constructor parameters — see spec §3 rule 5).
 * A subclass only has to implement rules(); authorize()/messages()/attributes() default to Laravel's own defaults.
 */
export abstract class FormRequest {
  abstract rules(): Rules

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
   * returns false), then validates request.all() against rules()/messages()/attributes() and returns the typed
   * validated data (or throws the 422 ValidationError — see ValidatorImpl.validated()).
   */
  static async validate<T = Record<string, unknown>>(this: new () => FormRequest): Promise<T> {
    const instance = new this()
    if (!(await instance.authorize())) throw new AuthorizationErrorImpl()

    const request = inject(HttpRequest)
    const factory = inject(ValidationFactory)
    const validator = factory.make(request.all(), instance.rules(), instance.messages(), instance.attributes())
    return validator.validated<T>()
  }
}
