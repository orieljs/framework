import type { HttpRequest, Rules } from '@orieljs/contracts'
import { HttpRequest as HttpRequestToken, ValidationFactory as ValidationFactoryToken } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { AuthorizationErrorImpl, FormRequest, ValidationFactoryImpl } from '@orieljs/validation'
import { afterEach, describe, expect, test } from 'vitest'

class FakeRequest implements Partial<HttpRequest> {
  constructor(private readonly data: Record<string, unknown>) {}
  all(): Record<string, unknown> {
    return this.data
  }
}

function boot(data: Record<string, unknown>) {
  const container = new Container()
  container.instance(HttpRequestToken, new FakeRequest(data) as never)
  container.instance(ValidationFactoryToken, new ValidationFactoryImpl())
  Container.setInstance(container)
}

afterEach(() => Container.setInstance(undefined))

class StorePostRequest extends FormRequest {
  rules(): Rules {
    return { title: 'required|string|max:255' }
  }
}

class AdminOnlyRequest extends FormRequest {
  rules(): Rules {
    return { title: 'required' }
  }
  override authorize(): boolean {
    return false
  }
}

describe('FormRequest.validate() (static, called on the subclass)', () => {
  test('returns only the validated keys when authorize() and rules() both pass', async () => {
    boot({ title: 'Hello world', extra: 'ignored' })
    const data = await StorePostRequest.validate()
    expect(data).toEqual({ title: 'Hello world' })
  })

  test('throws the Validation error (422) when a rule fails', async () => {
    boot({})
    // Like Laravel, a missing field only runs implicit rules (required*), and a failed implicit rule stops that
    // field, so "string" and "max" never add a second message here.
    await expect(StorePostRequest.validate()).rejects.toMatchObject({
      kind: 'Validation',
      status: 422,
      errors: { title: ['The title field is required.'] },
    })
  })

  test('throws AuthorizationErrorImpl (403) when authorize() returns false, before running any rule', async () => {
    boot({})
    await expect(AdminOnlyRequest.validate()).rejects.toBeInstanceOf(AuthorizationErrorImpl)
    await expect(AdminOnlyRequest.validate()).rejects.toMatchObject({ kind: 'Authorization', status: 403 })
  })

  test('custom messages() and attributes() are honored', async () => {
    class CustomRequest extends FormRequest {
      rules(): Rules {
        return { email: 'required' }
      }
      override messages(): Record<string, string> {
        return { 'email.required': 'Give us your email!' }
      }
      override attributes(): Record<string, string> {
        return { email: 'work email' }
      }
    }
    boot({})
    await expect(CustomRequest.validate()).rejects.toMatchObject({
      errors: { email: ['Give us your email!'] },
    })
  })

  test('rules() may be async, to await something first (the signed-in user)', async () => {
    class ProfileUpdateRequest extends FormRequest {
      async rules() {
        const user = await new Promise<{ id: number }>((resolve) => setTimeout(() => resolve({ id: 7 }), 1))
        return { email: ['required', 'email'], id: ['required', `in:${user.id}`] } as const
      }
    }
    boot({ email: 'ann@example.com', id: 7 })
    expect(await ProfileUpdateRequest.validate()).toEqual({ email: 'ann@example.com', id: 7 })
    boot({ email: 'ann@example.com', id: 8 })
    await expect(ProfileUpdateRequest.validate()).rejects.toMatchObject({ errors: { id: ['The selected id is invalid.'] } })
  })

  test('default authorize()/messages()/attributes() require no override', async () => {
    boot({ title: 'x' })
    expect(await StorePostRequest.validate()).toEqual({ title: 'x' })
  })
})
