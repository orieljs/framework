import type { HttpResponse } from '@orieljs/contracts'
import { ConfigRepository, HttpRequest as HttpRequestToken, type HttpRequest } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { Container } from '@orieljs/container'
import { CursorPaginator, LengthAwarePaginator, Paginator } from '@orieljs/database'
import { IncomingRequest, JsonResource, MissingValue, ResourceCollection } from '@orieljs/http'
import { afterEach, describe, expect, test } from 'vitest'

afterEach(() => Container.setInstance(undefined))

interface Post {
  id: number
  title: string
  secret: string
  published_at: Date | null
  author?: { id: number; name: string } | null
}

class AuthorResource extends JsonResource<{ id: number; name: string }> {
  override toArray(_request: HttpRequest) {
    return { id: this.resource.id, name: this.resource.name }
  }
}

class PostResource extends JsonResource<Post> {
  static admin = false

  override toArray(_request: HttpRequest) {
    return {
      id: this.resource.id,
      title: this.resource.title,
      published_at: this.resource.published_at,
      draft: this.when(this.resource.published_at === null, () => true),
      shown: this.when(false, 'a', 'b'),
      ...this.mergeWhen(PostResource.admin, { secret: this.resource.secret }),
      author: this.resource.author === undefined ? AuthorResource.make(new MissingValue()) : AuthorResource.make(this.resource.author as never),
      co_authors: [AuthorResource.make({ id: 3, name: 'Cy' }), AuthorResource.make({ id: 4, name: 'Di' })],
    }
  }
}

const post = (overrides: Partial<Post> = {}): Post => ({ id: 1, title: 'Hello', secret: 's3cret', published_at: null, ...overrides })
const request = (url = 'https://example.com/posts') => new IncomingRequest(new Request(url))

describe('JsonResource', () => {
  test('resolve() drops a when() that fails, runs a callback that holds, and gives the fallback', () => {
    const resolved = new PostResource(post({ published_at: new Date('2026-01-02T03:04:05Z') })).resolve(request()) as Record<string, unknown>
    expect('draft' in resolved).toBe(false)
    expect(resolved.shown).toBe('b')
    expect((new PostResource(post()).resolve(request()) as Record<string, unknown>).draft).toBe(true)
  })

  test('mergeWhen spreads its values only when the condition holds', () => {
    expect('secret' in (new PostResource(post()).resolve(request()) as object)).toBe(false)
    PostResource.admin = true
    try {
      expect((new PostResource(post()).resolve(request()) as Record<string, unknown>).secret).toBe('s3cret')
    } finally {
      PostResource.admin = false
    }
  })

  test('a nested resource and an array of them resolve inside the parent', () => {
    const resolved = new PostResource(post({ author: { id: 2, name: 'Bo' } })).resolve(request()) as Record<string, unknown>
    expect(resolved.author).toEqual({ id: 2, name: 'Bo' })
    expect(resolved.co_authors).toEqual([
      { id: 3, name: 'Cy' },
      { id: 4, name: 'Di' },
    ])
  })

  test('a resource made from a MissingValue drops its key, and one over null is null', () => {
    expect('author' in (new PostResource(post()).resolve(request()) as object)).toBe(false)
    expect((new PostResource(post({ author: null })).resolve(request()) as Record<string, unknown>).author).toBeNull()
  })

  test("dates serialize as a model's do", () => {
    const resolved = new PostResource(post({ published_at: new Date('2026-01-02T03:04:05Z') })).resolve(request()) as Record<string, unknown>
    expect(resolved.published_at).toBe('2026-01-02T03:04:05.000000Z')
  })

  test("the default toArray() is the resource's own toArray(), the object, or {} for null", () => {
    expect(new JsonResource({ toArray: () => ({ from: 'toArray' }) }).resolve(request())).toEqual({ from: 'toArray' })
    expect(new JsonResource({ plain: true }).resolve(request())).toEqual({ plain: true })
    expect(new JsonResource(null).resolve(request())).toEqual({})
  })

  test("JSON.stringify of a resource is its resolved JSON, unwrapped (Laravel's jsonSerialize())", () => {
    const container = new Container()
    container.instance(HttpRequestToken, request())
    Container.setInstance(container)
    expect(JSON.parse(JSON.stringify(new AuthorResource({ id: 2, name: 'Bo' })))).toEqual({ id: 2, name: 'Bo' })
  })

  test("whenCounted() finishes the name with _count, as Laravel's snake()->finish('_count')", () => {
    class CountsResource extends JsonResource<{ getAttributes(): Record<string, unknown> }> {
      override toArray(_request: HttpRequest) {
        return { approved: this.whenCounted('approved_count'), comments: this.whenCounted('comments'), co_authors: this.whenCounted('coAuthors') }
      }
    }
    const counted = { getAttributes: () => ({ approved_count: 2, comments_count: 5, co_authors_count: 1 }) }
    expect(new CountsResource(counted).resolve(request())).toEqual({ approved: 2, comments: 5, co_authors: 1 })
  })

  test('outside a request toArray() gets a request for APP_URL', () => {
    const container = new Container()
    container.instance(ConfigRepository, new Repository({ app: { url: 'https://app.test' } }))
    Container.setInstance(container)
    let seen = ''
    class Seeing extends JsonResource<null> {
      override toArray(request: HttpRequest) {
        seen = request.url()
        return {}
      }
    }
    void JSON.stringify(new Seeing(null))
    expect(seen).toBe('https://app.test')
  })
})

class TaggedResource extends JsonResource<{ id: number }> {
  override toArray(_request: HttpRequest) {
    return { id: this.resource.id }
  }
  override with(_request: HttpRequest) {
    return { links: { self: `/things/${this.resource.id}` } }
  }
  override withResponse(_request: HttpRequest, response: HttpResponse | Response) {
    response.headers.set('X-Resource', 'Tagged')
  }
}

class AlreadyWrapped extends JsonResource<null> {
  override toArray(_request: HttpRequest) {
    return { data: { id: 7 }, extra: true }
  }
}

const body = async (response: HttpResponse | Response) => (await response.json()) as Record<string, unknown>

describe('responses', () => {
  afterEach(() => void (JsonResource.wrapper = 'data'))

  test('additional() and with() add top-level keys beside data', async () => {
    const response = await new TaggedResource({ id: 3 }).additional({ meta: { version: 2 } }).toResponse(request())
    expect([response.status, response.headers.get('content-type')]).toEqual([200, 'application/json'])
    expect(await body(response)).toEqual({ data: { id: 3 }, links: { self: '/things/3' }, meta: { version: 2 } })
  })

  test('withoutWrapping() leaves the JSON bare, unless additional() needs the data key', async () => {
    JsonResource.withoutWrapping()
    expect(await body(await new AuthorResource({ id: 2, name: 'Bo' }).toResponse(request()))).toEqual({ id: 2, name: 'Bo' })
    expect(await body(await new AuthorResource({ id: 2, name: 'Bo' }).additional({ meta: 1 }).toResponse(request()))).toEqual({ data: { id: 2, name: 'Bo' }, meta: 1 })
    JsonResource.wrap('item')
    expect(await body(await new AuthorResource({ id: 2, name: 'Bo' }).toResponse(request()))).toEqual({ item: { id: 2, name: 'Bo' } })
  })

  test("a toArray() that already has the wrapper key isn't wrapped twice", async () => {
    expect(await body(await new AlreadyWrapped(null).toResponse(request()))).toEqual({ data: { id: 7 }, extra: true })
  })

  test("response().setStatusCode(202).header('X-Value', 'True') answers with both", async () => {
    const response = await new AuthorResource({ id: 2, name: 'Bo' }).response().setStatusCode(202).header('X-Value', 'True').withHeaders({ 'X-Other': '1' }).toResponse(request())
    expect([response.status, response.headers.get('X-Value'), response.headers.get('X-Other')]).toEqual([202, 'True', '1'])
  })

  test('withResponse() sets a header', async () => {
    expect((await new TaggedResource({ id: 1 }).toResponse(request())).headers.get('X-Resource')).toBe('Tagged')
  })
})

const authors = [
  { id: 1, name: 'Ann' },
  { id: 2, name: 'Bo' },
  { id: 3, name: 'Cy' },
]

class AuthorCollection extends ResourceCollection<AuthorResource> {
  override collects = AuthorResource
}

describe('collections', () => {
  test('Resource.collection() of a collection answers {data: […]}', async () => {
    const response = await AuthorResource.collection(authors).toResponse(request())
    expect(await body(response)).toEqual({ data: authors })
    expect(AuthorResource.collection(authors).count()).toBe(3)
  })

  test("of a length-aware paginator it adds Laravel's links and meta", async () => {
    const page = new LengthAwarePaginator(authors.slice(0, 2), 3, 2, 1, { path: 'https://example.com/authors' })
    const json = await body(await AuthorResource.collection(page).toResponse(request()))
    expect(json.data).toEqual(authors.slice(0, 2))
    expect(json.links).toEqual({ first: 'https://example.com/authors?page=1', last: 'https://example.com/authors?page=2', prev: null, next: 'https://example.com/authors?page=2' })
    expect(Object.keys(json.meta as object)).toEqual(['current_page', 'from', 'last_page', 'links', 'path', 'per_page', 'to', 'total'])
  })

  test('of a simple paginator', async () => {
    const page = new Paginator(authors, 2, 1, { path: 'https://example.com/authors' })
    const json = await body(await AuthorResource.collection(page).toResponse(request()))
    expect((json.links as Record<string, unknown>).last).toBeNull()
    expect(Object.keys(json.meta as object)).toEqual(['current_page', 'current_page_url', 'from', 'path', 'per_page', 'to'])
  })

  test('of a cursor paginator', async () => {
    const page = new CursorPaginator(authors, 2, undefined, { path: 'https://example.com/authors', parameters: ['id'] })
    const json = await body(await AuthorResource.collection(page).toResponse(request()))
    expect(json.data).toEqual(authors.slice(0, 2))
    expect(Object.keys(json.meta as object)).toEqual(['path', 'per_page', 'next_cursor', 'prev_cursor'])
  })

  test("a collection's collects field wraps its items", () => {
    const collection = new AuthorCollection(authors)
    expect(collection.collection.first()).toBeInstanceOf(AuthorResource)
    expect(collection.resolve(request())).toEqual(authors)
  })

  test('without collects the items keep their own JSON', () => {
    const items = [{ toJSON: () => ({ own: 1 }) }, { plain: 2 }]
    expect(JSON.parse(JSON.stringify(new ResourceCollection(items)))).toEqual([{ own: 1 }, { plain: 2 }])
  })

  test('with() and additional() merge beside links and meta', async () => {
    class Tagged extends ResourceCollection<AuthorResource> {
      override collects = AuthorResource
      override with() {
        return { meta: { source: 'tests' } }
      }
    }
    const page = new LengthAwarePaginator(authors.slice(0, 2), 3, 2, 1, { path: 'https://example.com/authors' })
    const json = await body(await new Tagged(page).additional({ extra: true }).toResponse(request()))
    expect(Object.keys(json)).toEqual(['data', 'links', 'meta', 'extra'])
    expect((json.meta as Record<string, unknown>).source).toBe('tests')
    expect((json.meta as Record<string, unknown>).total).toBe(3)
  })
})
