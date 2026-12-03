import type { HttpRequest, Rules, Validator } from '@orieljs/contracts'
import { HttpRequest as HttpRequestToken, ValidationFactory as ValidationFactoryToken } from '@orieljs/contracts'
import { Container, inject } from '@orieljs/container'
import { IncomingRequest } from '@orieljs/http'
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

/** A real request with a JSON body, bound as the current one. */
async function bootRequest(data: Record<string, unknown>): Promise<IncomingRequest> {
  const raw = new Request('http://localhost/posts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
  const request = await new IncomingRequest(raw).load()
  const container = new Container()
  container.instance(HttpRequestToken, request)
  container.instance(ValidationFactoryToken, new ValidationFactoryImpl())
  Container.setInstance(container)
  return request
}

const errorsOf = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    return (error as { errors: Record<string, string[]> }).errors
  }
  throw new Error('it passed')
}

describe("Laravel's hooks", () => {
  test('prepareForValidation() runs before authorize() and what it merges is validated', async () => {
    const order: string[] = []
    class SlugRequest extends FormRequest {
      protected override prepareForValidation(): void {
        order.push('prepare')
        const request = inject(HttpRequestToken)
        request.merge({ slug: String(request.input('title')).toLowerCase().replace(/ /g, '-') })
      }
      override authorize(): boolean {
        order.push('authorize')
        return true
      }
      rules() {
        return { title: 'required', slug: 'required|alpha_dash' } as const
      }
    }
    await bootRequest({ title: 'Hello world' })
    expect(await SlugRequest.validate()).toEqual({ title: 'Hello world', slug: 'hello-world' })
    expect(order).toEqual(['prepare', 'authorize'])
  })

  test('after() callbacks run after the rules and can fail a field, also when the rules failed', async () => {
    class PostRequest extends FormRequest {
      rules() {
        return { title: 'required', body: 'required' } as const
      }
      protected override after() {
        return [
          (validator: Validator) => {
            if (String(inject(HttpRequestToken).input('title')).includes('spam')) validator.fail('title', 'No spam.')
          },
        ]
      }
    }
    await bootRequest({ title: 'spam', body: 'Text' })
    expect(await errorsOf(PostRequest.validate())).toEqual({ title: ['No spam.'] })
    await bootRequest({ title: 'spam' })
    expect(await errorsOf(PostRequest.validate())).toEqual({ body: ['The body field is required.'], title: ['No spam.'] })
    await bootRequest({ title: 'Fine', body: 'Text' })
    expect(await PostRequest.validate()).toEqual({ title: 'Fine', body: 'Text' })
  })

  test('stopOnFirstFailure stops at the first failing field', async () => {
    class StopRequest extends FormRequest {
      protected override stopOnFirstFailure = true
      rules() {
        return { title: 'required', body: 'required' } as const
      }
    }
    await bootRequest({})
    expect(await errorsOf(StopRequest.validate())).toEqual({ title: ['The title field is required.'] })
  })
})

describe('request().safe()', () => {
  test('request().safe() reads the last validate()', async () => {
    const request = await bootRequest({ title: 'Hi', body: 'Text', tags: ['a', 'b'], extra: 1 })
    await request.validate({ title: 'required|string', body: 'required|string', tags: 'array' })
    const safe = request.safe()
    expect(safe.only('title')).toEqual({ title: 'Hi' })
    expect(safe.except('body', 'tags')).toEqual({ title: 'Hi' })
    expect(safe.merge({ author: 7 }).all()).toEqual({ title: 'Hi', body: 'Text', tags: ['a', 'b'], author: 7 })
    expect(safe.collect('tags').all()).toEqual(['a', 'b'])
    expect([safe.has('title'), safe.has('extra'), safe.input('title'), safe.input('missing', 'none')]).toEqual([true, false, 'Hi', 'none'])
    await StorePostRequest.validate()
    expect(request.safe().all()).toEqual({ title: 'Hi' })
  })

  test('before any validation it throws', async () => {
    const request = await bootRequest({ title: 'Hi' })
    expect(() => request.safe()).toThrow('safe() reads what validate() returned: validate the request first.')
  })

  test('a field named safe stays a field', async () => {
    const request = await bootRequest({ safe: 'yes' })
    expect(await request.validate({ safe: 'required' })).toEqual({ safe: 'yes' })
    expect(request.input('safe')).toBe('yes')
    expect(request.safe().input('safe')).toBe('yes')
  })
})
