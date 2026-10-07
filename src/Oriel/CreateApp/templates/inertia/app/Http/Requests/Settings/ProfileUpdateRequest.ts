import { FormRequest, request, Rule } from '@orieljs/framework'
import type { Rules } from '@orieljs/framework/contracts'
import type { User } from '../../../Models/User'

export class ProfileUpdateRequest extends FormRequest {
  /** Get the validation rules that apply to the request. */
  rules(): Rules {
    return {
      name: ['required', 'string', 'max:255'],

      email: ['required', 'string', 'lowercase', 'email', 'max:255', Rule.unique('users').ignore(request().user<User>()!.id)],
    }
  }
}
