import { FormRequest } from '@orieljs/framework'

export class StorePostRequest extends FormRequest {
  override authorize(): boolean {
    return true
  }

  rules(): Record<string, string> {
    return { title: 'required|string|max:255', body: 'required|string' }
  }
}
