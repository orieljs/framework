import type { HttpRequest } from '@orieljs/contracts'
import type { LengthAwarePaginator } from '@orieljs/database'
import { JsonResource, type AnonymousResourceCollection, type ResourceBody, type ResourceJson } from '@orieljs/http'
import { expectTypeOf, test } from 'vitest'

interface User {
  id: number
  name: string
  secret: string
}

interface Post {
  id: number
  title: string
  published_at: Date | null
  user(): { getResults(): Promise<User> }
  relationLoaded(name: string): boolean
}

class UserResource extends JsonResource<User> {
  override toArray(_request: HttpRequest) {
    return { id: this.resource.id, name: this.resource.name, ...this.mergeWhen(false, { secret: this.resource.secret }) }
  }
}

class PostResource extends JsonResource<Post> {
  override toArray(_request: HttpRequest) {
    return { id: this.resource.id, published_at: this.resource.published_at, user: UserResource.make(this.whenLoaded('user')) }
  }
}

type UserJson = { id: number; name: string; secret?: string }
type PostJson = { id: number; published_at: string | null; user?: UserJson }

test("a resource's JSON is typed from toArray()", () => {
  expectTypeOf<ResourceJson<UserResource>>().toEqualTypeOf<UserJson>()
  expectTypeOf<ResourceJson<PostResource>>().toEqualTypeOf<PostJson>()
})

test("a collection's JSON is an array of its resource's", () => {
  expectTypeOf<ResourceJson<AnonymousResourceCollection<PostResource, Post[]>>>().toEqualTypeOf<PostJson[]>()
})

test('the body of a paginated collection has links and meta', () => {
  type Body = ResourceBody<AnonymousResourceCollection<PostResource, LengthAwarePaginator<Post>>>
  expectTypeOf<Body['data']>().toEqualTypeOf<PostJson[]>()
  expectTypeOf<Body['links']>().toEqualTypeOf<{ first: string | null; last: string | null; prev: string | null; next: string | null }>()
  expectTypeOf<Body['meta']['total']>().toEqualTypeOf<number>()
  expectTypeOf<Body['meta']['links']>().toEqualTypeOf<Array<{ url: string | null; label: string; active: boolean }>>()
  expectTypeOf<ResourceBody<PostResource>>().toEqualTypeOf<{ data: PostJson }>()
})

declare const post: Post

const _withMeta = PostResource.make(post).additional({ meta: { version: 2 } })

test('additional() data is in the body type', () => {
  expectTypeOf<ResourceBody<typeof _withMeta>>().toEqualTypeOf<{ data: PostJson; meta: { version: number } }>()
})
