import { Factory, Model, type HasFactory, type Many } from '@orieljs/database'
import type { Collection } from '@orieljs/collections'
import { expectTypeOf, test } from 'vitest'

class Member extends Model {
  declare static factory: HasFactory<MemberFactory>
}

class MemberFactory extends Factory<Member> {
  model = Member
  definition() {
    return { name: 'Ann', email_verified_at: new Date() }
  }

  unverified(): this {
    return this.state({ email_verified_at: null })
  }
}

class Post extends Model {}

test("declare static factory: HasFactory<F> types Model.factory() as the model's own factory (Laravel's @use HasFactory<F>)", () => {
  expectTypeOf(Member.factory()).toEqualTypeOf<MemberFactory>()
  expectTypeOf(Member.factory().unverified().create()).resolves.toEqualTypeOf<Member>()
  expectTypeOf(Member.factory(3)).toEqualTypeOf<MemberFactory & Many>()
  expectTypeOf(Member.factory(3).unverified().create()).resolves.toEqualTypeOf<Collection<Member>>()
})

test('a model without the declaration keeps the generic Factory', () => {
  expectTypeOf(Post.factory()).toEqualTypeOf<Factory<Post>>()
})

test('has() and for() take a counted factory, typed or generic', () => {
  expectTypeOf(Member.factory().has(Member.factory(3))).toEqualTypeOf<MemberFactory>()
  expectTypeOf(Member.factory().has(Post.factory().count(2), 'posts')).toEqualTypeOf<MemberFactory>()
  expectTypeOf(Post.factory().count(2).for(Member.factory())).toEqualTypeOf<Factory<Post> & Many>()
})
