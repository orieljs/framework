import { FormRequest } from '@orieljs/framework'

/** A user's sign-up form: what precognitive requests validate field by field. */
export class StoreUserRequest extends FormRequest {
  static allowed = true

  override authorize(): boolean {
    return StoreUserRequest.allowed
  }

  rules() {
    return { name: 'required|string|min:3', email: 'required|email' } as const
  }
}
