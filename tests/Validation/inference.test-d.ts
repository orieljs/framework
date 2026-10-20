import type { NumericValue, RuleTyping, Rules, UploadedFile } from '@orieljs/contracts'
import type { InferRuleType, InferValidatedType } from '@orieljs/validation'
import { expectTypeOf, test } from 'vitest'

test('the type rules: what each lets through, a form field arriving as text included', () => {
  expectTypeOf<InferRuleType<'required|string|max:255'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'required|integer|min:1'>>().toEqualTypeOf<number | `${number}`>()
  expectTypeOf<InferRuleType<'numeric'>>().toEqualTypeOf<NumericValue>()
  expectTypeOf<InferRuleType<'boolean'>>().toEqualTypeOf<boolean | 0 | 1 | '0' | '1'>()
  expectTypeOf<InferRuleType<'array'>>().toEqualTypeOf<unknown[]>()
  expectTypeOf<InferRuleType<'email'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'date|after:today'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'image|max:2048|dimensions:min_width=800'>>().toEqualTypeOf<UploadedFile>()
  expectTypeOf<InferRuleType<'accepted'>>().toEqualTypeOf<true | 1 | 'yes' | 'on' | '1' | 'true'>()
})

test('rules that only check a value change nothing; a field with no type rule is unknown', () => {
  expectTypeOf<InferRuleType<'confirmed'>>().toEqualTypeOf<unknown>()
  expectTypeOf<InferRuleType<'required|confirmed'>>().toEqualTypeOf<unknown>()
  expectTypeOf<InferRuleType<'unknown_rule|string'>>().toEqualTypeOf<string>()
})

test('rules intersect: a string that is an integer is the text of a number', () => {
  expectTypeOf<InferRuleType<'string|integer'>>().toEqualTypeOf<`${number}`>()
  expectTypeOf<InferRuleType<'string|in:draft,publish'>>().toEqualTypeOf<'draft' | 'publish'>()
})

test('in:a,b reads its parameters; a number in the list lets its text and the number through', () => {
  expectTypeOf<InferRuleType<'in:draft,publish,schedule'>>().toEqualTypeOf<'draft' | 'publish' | 'schedule'>()
  expectTypeOf<InferRuleType<'in:1,2'>>().toEqualTypeOf<'1' | '2' | 1 | 2>()
  expectTypeOf<InferRuleType<'integer|in:1,2'>>().toEqualTypeOf<'1' | '2' | 1 | 2>()
})

test('nullable adds null unless required rules it out', () => {
  expectTypeOf<InferRuleType<'nullable|integer'>>().toEqualTypeOf<NumericValue | null>()
  expectTypeOf<InferRuleType<'sometimes|nullable|string'>>().toEqualTypeOf<string | null>()
  expectTypeOf<InferRuleType<'required|nullable|string'>>().toEqualTypeOf<string>()
  expectTypeOf<InferRuleType<'nullable|required_if:action,schedule|date'>>().toEqualTypeOf<string | null>()
})

test('a rule string known only as string infers unknown', () => {
  expectTypeOf<InferRuleType<string>>().toEqualTypeOf<unknown>()
})

test('keys: required ones always there, the others optional, as validated() returns only what was sent', () => {
  const _rules = {
    title: 'required|string|max:255',
    excerpt: ['required', 'string', 'max:500'],
    age: 'nullable|integer',
    publish_at: 'nullable|required_if:action,schedule|date|after:now',
    action: ['required', 'in:draft,publish,schedule'],
    terms: 'accepted',
  } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{
    title: string
    excerpt: string
    age?: NumericValue | null
    publish_at?: string | null
    action: 'draft' | 'publish' | 'schedule'
    terms: true | 1 | 'yes' | 'on' | '1' | 'true'
  }>()
})

test('dotted keys nest, wildcards make arrays', () => {
  const _rules = {
    tags: ['nullable', 'array'],
    'tags.*': ['integer', 'exists:tags,id'],
    'author.name': 'required|string',
    'author.email': 'email',
    'items.*.name': 'required|string',
    'items.*.qty': 'integer',
    'matrix.*.*': 'numeric',
  } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{
    tags?: NumericValue[] | null
    author: { name: string; email?: string }
    items?: Array<{ name: string; qty?: NumericValue }> | Record<string, { name: string; qty?: NumericValue }>
    matrix?: Array<NumericValue[] | Record<string, NumericValue>> | Record<string, NumericValue[] | Record<string, NumericValue>>
  }>()
})

test('a wildcard is an array when its parent has array or list; without one, validated() may give an object', () => {
  // { items: [{}, { qty: 1 }] } validates to { items: { '1': { qty: 1 } } }, and an object under items.* stays one.
  const _rules = {
    'items.*.qty': 'integer',
    lines: 'required|array',
    'lines.*.qty': 'integer',
    rows: 'list',
    'rows.*': 'string',
  } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{
    items?: Array<{ qty?: NumericValue }> | Record<string, { qty?: NumericValue }>
    lines: Array<{ qty?: NumericValue }>
    rows?: string[]
  }>()
})

test('rule objects: one that declares its typing sets it, any other changes nothing', () => {
  const typed = { validate: () => {}, __typing: undefined as { value: 'a' | 'b' } | undefined }
  const plain = { validate: () => {} }
  const _rules = { kind: ['required', typed], name: ['required', 'string', plain], other: [plain] } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{ kind: 'a' | 'b'; name: string; other?: unknown }>()
})

test('rules known only as Rules, or without as const, say nothing: each key optional, each value unknown', () => {
  expectTypeOf<InferValidatedType<Rules>>().toEqualTypeOf<Record<string, unknown>>()
  const _loose: { name: string; age: string } = { name: 'required|string', age: 'nullable|integer' }
  expectTypeOf<InferValidatedType<typeof _loose>>().toEqualTypeOf<{ name?: unknown; age?: unknown }>()
  const _array = { tags: ['required', 'array'] }
  expectTypeOf<InferValidatedType<typeof _array>>().toEqualTypeOf<{ tags?: unknown }>()
})

test('a dotted key without as const does not put its parent in', () => {
  const _dotted = { 'author.name': 'required|string', 'author.email': 'email' }
  expectTypeOf<InferValidatedType<typeof _dotted>>().toEqualTypeOf<{ author?: { name?: unknown; email?: unknown } }>()
})

test('sometimes: a missing key is skipped, so the key is optional even with required, which still rules out null', () => {
  expectTypeOf<InferRuleType<'sometimes|required|string'>>().toEqualTypeOf<string>()
  const _rules = {
    title: 'sometimes|required|string|max:255',
    note: 'sometimes|present|nullable|string',
    'author.name': 'sometimes|required|string',
    body: 'required|string',
  } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{
    title?: string
    note?: string | null
    author?: { name?: string }
    body: string
  }>()
})

test('in: with a list known only as a string says nothing, as the number 1 passes for "1"', () => {
  expectTypeOf<InferRuleType<`in:${string}`>>().toEqualTypeOf<unknown>()
  expectTypeOf<InferRuleType<`string|in:${string}`>>().toEqualTypeOf<string>()
  const statuses: string[] = ['draft', 'publish']
  const _rules = { status: ['required', `in:${statuses.join(',')}`], tags: ['array', `in:${statuses.join(',')}`] } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{ status: unknown; tags?: unknown[] }>()
})

test('a union of rule sets gives a union of data', () => {
  type R = { readonly title: 'required|string' } | { readonly title: 'required|string'; readonly slug: 'string' }
  expectTypeOf<InferValidatedType<R>>().toEqualTypeOf<{ title: string } | { title: string; slug?: string }>()
})

test('the presence vocabulary rule objects and later rules use: present, filled, excluded', () => {
  const present = { validate: () => {}, __typing: undefined as { presence: 'present' } | undefined }
  const filled = { validate: () => {}, __typing: undefined as { presence: 'filled' } | undefined }
  const excluded = { validate: () => {}, __typing: undefined as { presence: 'excluded' } | undefined }
  const _rules = {
    note: ['nullable', 'string', present],
    nick: ['nullable', 'string', filled],
    secret: ['string', excluded],
  } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{ note: string | null; nick?: string }>()
})

test('the optional presence: a key that may be left out (sometimes, the exclude_* rules) is optional, children and all', () => {
  expectTypeOf<{ presence: 'optional' }>().toExtend<RuleTyping>()
  const optional = { validate: () => {}, __typing: undefined as { presence: 'optional' } | undefined }
  const _rules = {
    vat: ['required', 'string', optional],
    user: [optional],
    'user.name': 'required|string',
  } as const
  expectTypeOf<InferValidatedType<typeof _rules>>().toEqualTypeOf<{ vat?: string; user?: { name: string } }>()
})
