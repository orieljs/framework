import type { NumericValue, Rules } from '@orieljs/contracts'
import { FormRequest } from '@orieljs/validation'
import { expectTypeOf, test } from 'vitest'

class StorePostRequest extends FormRequest {
  rules() {
    return {
      title: 'required|string|max:255',
      body: ['required', 'string'],
      tags: ['nullable', 'array'],
      'tags.*': ['integer', 'exists:tags,id'],
      action: ['required', 'in:draft,publish,schedule'],
      publish_at: 'nullable|required_if:action,schedule|date|after:now',
    } as const
  }
}

class WithoutAsConstRequest extends FormRequest {
  rules() {
    return { title: 'required|string', tags: ['nullable', 'array'] }
  }
}

class AnnotatedRequest extends FormRequest {
  rules(): Rules {
    return { title: 'required|string' }
  }
}

test('validate() returns the data typed from rules()', () => {
  expectTypeOf(StorePostRequest.validate()).resolves.toEqualTypeOf<{
    title: string
    body: string
    tags?: NumericValue[] | null
    action: 'draft' | 'publish' | 'schedule'
    publish_at?: string | null
  }>()
})

test('a rules() typed as Rules gives Record<string, unknown>', () => {
  expectTypeOf(AnnotatedRequest.validate()).resolves.toEqualTypeOf<Record<string, unknown>>()
})

test('rules() without as const keeps its keys, but their rule strings are only string: each key optional, each value unknown', () => {
  expectTypeOf(WithoutAsConstRequest.validate()).resolves.toEqualTypeOf<{ title?: unknown; tags?: unknown }>()
})

test('the data type comes from the rules, not from a type argument', () => {
  // @ts-expect-error: validate<T>() is gone; the rules give the type
  expectTypeOf(StorePostRequest.validate<{ title: string }>()).toBeObject()
})

test('an async rules() types the data the same way', () => {
  class ProfileUpdateRequest extends FormRequest {
    async rules() {
      return { name: 'required|string', email: ['required', 'email'] } as const
    }
  }
  expectTypeOf(ProfileUpdateRequest.validate()).resolves.toEqualTypeOf<{ name: string; email: string }>()
})
