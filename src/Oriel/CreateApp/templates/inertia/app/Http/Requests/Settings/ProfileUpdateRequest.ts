import { FormRequest, request, Rule } from '@orieljs/framework'
import type { User } from '../../../Models/User'

export class ProfileUpdateRequest extends FormRequest {
  /** Get the validation rules that apply to the request. */
  async rules() {
    const user = (await request().user<User>())!

    return {
      name: ['required', 'string', 'max:255'],

      email: ['required', 'string', 'lowercase', 'email', 'max:255', Rule.unique('users').ignore(user.id)],
    } as const
  }
}
