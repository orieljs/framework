import type { NumericValue, Rules } from '@orieljs/contracts'
import { Component } from '@orieljs/live'
import { expectTypeOf, test } from 'vitest'

class Profile extends Component {
  name = ''
  age = ''

  render() {
    return '<div></div>'
  }
}

declare const profile: Profile

test('validate() types the data from the rules it is given, as request().validate() does', () => {
  expectTypeOf(profile.validate({ name: 'required|string|max:255', age: 'nullable|integer' })).resolves.toEqualTypeOf<{
    name: string
    age?: NumericValue | null
  }>()
  expectTypeOf(profile.validate({ tags: ['array'], 'tags.*': 'in:news,blog' }, { 'tags.in': 'Pick a listed tag.' })).resolves.toEqualTypeOf<{
    tags?: Array<'news' | 'blog'>
  }>()
})

test('rules known only as Rules give Record<string, unknown>', () => {
  const rules: Rules = { name: 'required|string' }
  expectTypeOf(profile.validate(rules)).resolves.toEqualTypeOf<Record<string, unknown>>()
})

test('a data shape is no longer a type argument', () => {
  // @ts-expect-error: the type argument is the rules' type; { name: number } is not a set of rules
  void profile.validate<{ name: number }>({ name: 'required' })
})
