import type { InertiaPageResponse, PagePropsFrom, Serialized, SharedPropsFrom } from '@orieljs/inertia'
import { AlwaysProp, DeferProp, MergeProp, OptionalProp, type InertiaMiddleware } from '@orieljs/inertia'
import type { HttpRequest } from '@orieljs/contracts'
import { JsonResource, type AnonymousResourceCollection } from '@orieljs/http'
import { expectTypeOf, test } from 'vitest'

class FakeModel {
  declare $attributes?: { id: number; published_at: Date | null }
  toJSON(): Record<string, unknown> {
    return {}
  }
}

test('Serialized<> follows JSON.stringify(toJSON())', () => {
  expectTypeOf<Serialized<Date>>().toEqualTypeOf<string>()
  expectTypeOf<Serialized<() => Promise<number>>>().toEqualTypeOf<number>()
  expectTypeOf<Serialized<FakeModel>>().toEqualTypeOf<{ id: number; published_at: string | null }>()
  expectTypeOf<Serialized<{ toJSON(): string[] }>>().toEqualTypeOf<string[]>()
  expectTypeOf<Serialized<Array<{ at: Date }>>>().toEqualTypeOf<Array<{ at: string }>>()
})

test('a page prop model leaves out its hidden columns', () => {
  class FakeUser {
    declare $attributes?: { id: number; name: string; password: string; remember_token: string | null }
    declare $hidden?: 'password' | 'remember_token'
    toJSON(): Record<string, unknown> {
      return {}
    }
  }
  expectTypeOf<Serialized<FakeUser>>().toEqualTypeOf<{ id: number; name: string }>()
  expectTypeOf<Serialized<FakeModel>>().toEqualTypeOf<{ id: number; published_at: string | null }>()
})

test('PagePropsFrom<> reads the props of one component, unwrapping prop types', () => {
  type Action = () => Promise<
    | InertiaPageResponse<'Posts/Index', { posts: FakeModel[]; stats: DeferProp<{ views: number }>; tab: OptionalProp<string>; items: MergeProp<number[]>; errors: AlwaysProp<Record<string, string>> }>
    | InertiaPageResponse<'Posts/Empty', { none: true }>
    | { targetUrl: string }
  >
  expectTypeOf<PagePropsFrom<ReturnType<Action>, 'Posts/Index'>>().toEqualTypeOf<{
    posts: Array<{ id: number; published_at: string | null }>
    items: number[]
    errors: Record<string, string>
    stats?: { views: number }
    tab?: string
  }>()
  expectTypeOf<PagePropsFrom<ReturnType<Action>, 'Posts/Empty'>>().toEqualTypeOf<{ none: true }>()
  expectTypeOf<PagePropsFrom<ReturnType<Action>, 'Missing'>>().toBeNever()
})

test('SharedPropsFrom<> reads the middleware share() result', () => {
  class Share {
    async share() {
      return { errors: new AlwaysProp<Record<string, string>>({}), auth: { user: null as { name: string } | null } }
    }
  }
  expectTypeOf<SharedPropsFrom<Share>>().toEqualTypeOf<{ errors: Record<string, string>; auth: { user: { name: string } | null } }>()
  expectTypeOf<SharedPropsFrom<InertiaMiddleware>>().toHaveProperty('errors')
})

// API resources as props: they arrive as their response body.
interface ResourcePost {
  id: number
  title: string
}
class ResourcePostResource extends JsonResource<ResourcePost> {
  override toArray(_request: HttpRequest) {
    return { id: this.resource.id, title: this.resource.title }
  }
}

test('Serialized<> of a resource is its body', () => {
  expectTypeOf<Serialized<ResourcePostResource>>().toEqualTypeOf<{ data: { id: number; title: string } }>()
  expectTypeOf<Serialized<AnonymousResourceCollection<ResourcePostResource, ResourcePost[]>>>().toEqualTypeOf<{ data: Array<{ id: number; title: string }> }>()
})
