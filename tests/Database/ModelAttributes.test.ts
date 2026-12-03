import { Collection } from '@orieljs/collections'
import { InvalidCastError, MassAssignmentError, Model, type CastsAttributes } from '@orieljs/database'
import { describe, expect, test } from 'vitest'

enum Status {
  Draft = 'draft',
  Live = 'live',
}
enum Priority {
  Low = 1,
  High = 2,
}

class Money implements CastsAttributes<{ cents: number } | null, { cents: number } | null> {
  get(_model: object, _key: string, value: unknown) {
    return value === null || value === undefined ? null : { cents: Number(value) }
  }
  set(_model: object, _key: string, value: { cents: number } | null) {
    return value === null ? null : value.cents
  }
}

class Post extends Model {
  declare id: number
  declare title: string
  declare body: string | null
  declare meta: { views: number; tags: string[] } | null
  declare published_at: Date | null
  declare excerpt: string

  protected override fillable = ['title', 'body', 'meta', 'published_at', 'status', 'price']
  protected override hidden = ['secret']
  protected override appends = ['excerpt']
  protected override casts = {
    meta: 'json',
    published_at: 'datetime',
    status: Status,
    priority: Priority,
    price: Money,
    votes: 'int',
    rating: 'float',
    amount: 'decimal:2',
    code: 'string',
    active: 'boolean',
    tags: 'collection',
    birthday: 'date',
    seen: 'timestamp',
  } as const

  getExcerptAttribute(): string {
    return String(this.getAttribute('body') ?? '').slice(0, 5)
  }

  setTitleAttribute(value: string): void {
    this.attributes.title = value.trim()
  }
}

class BlogPost extends Model {}
class Misconfigured extends Model {
  protected override casts = { price: 'money', rate: 'decimal:x' } as unknown as Record<string, 'int'>
}

class Person extends Model {
  protected override table = 'humans'
}
class Guarded extends Model {}
class Open extends Model {
  protected override guarded: string[] = []
}
class ProtectAdmin extends Model {
  protected override guarded = ['is_admin']
}

/** A post as if loaded from the database. */
const loaded = (attributes: Record<string, unknown>) => new Post().setRawAttributes(attributes, true)

describe('the attribute proxy', () => {
  test('unknown properties are attributes; real members stay members', () => {
    const post = new Post()
    post.title = '  Hello  '
    expect(post.title).toBe('Hello')
    expect(post.getAttributes()).toEqual({ title: 'Hello' })
    expect(post.getAttribute('missing')).toBeUndefined()
    post.timestamps = false
    expect(post.getAttributes()).toEqual({ title: 'Hello' })
    expect(post.exists).toBe(false)
  })

  test('make() fills; table, key and foreign key names follow Laravel\'s conventions', () => {
    expect(Post.make({ title: 'Hi' }).title).toBe('Hi')
    expect(new BlogPost().getTable()).toBe('blog_posts')
    expect(new Person().getTable()).toBe('humans')
    expect(new BlogPost().getForeignKey()).toBe('blog_post_id')
    expect(new Post().qualifyColumn('title')).toBe('posts.title')
    expect(new Post().qualifyColumn('users.id')).toBe('users.id')
    expect(new Post().getQualifiedKeyName()).toBe('posts.id')
  })
})

describe('mass assignment (Review Focus #3)', () => {
  test('non-fillable keys, the primary key and injected flags are dropped', () => {
    const post = Post.make({ id: 99, title: 'Hi', is_admin: true, _token: 'x' })
    expect(post.getAttributes()).toEqual({ title: 'Hi' })
  })

  test('a totally guarded model refuses mass assignment', () => {
    expect(() => Guarded.make({ name: 'x' })).toThrow(MassAssignmentError)
    expect(() => Guarded.make({ name: 'x' })).toThrow('Add [name] to fillable property to allow mass assignment on [Guarded].')
  })

  test('guarded lists, forceFill and unguarded()', () => {
    expect(Open.make({ id: 1, name: 'x' }).getAttributes()).toEqual({ id: 1, name: 'x' })
    expect(ProtectAdmin.make({ name: 'x', is_admin: true, 'a.b': 1 }).getAttributes()).toEqual({ name: 'x' })
    expect(new Guarded().forceFill({ is_admin: true }).getAttributes()).toEqual({ is_admin: true })
    expect(Model.unguarded(() => Guarded.make({ is_admin: true }).getAttributes())).toEqual({ is_admin: true })
    expect(() => Guarded.make({ is_admin: true })).toThrow(MassAssignmentError)
  })

  test('a guarded list is matched case-insensitively and odd keys are dropped', () => {
    for (const key of [' is_admin', 'is_admin ', 'IS_ADMIN', 'Is_Admin', 'is admin', 'is-admin', '1st']) {
      expect(ProtectAdmin.make({ name: 'x', [key]: true }).getAttributes()).toEqual({ name: 'x' })
    }
    expect(Open.make({ ' id': 1, name: 'x' }).getAttributes()).toEqual({ name: 'x' })
  })

  test('a fillable list matches keys exactly', () => {
    expect(Post.make({ ' title': 'x', 'TITLE': 'y', title: 'z' }).getAttributes()).toEqual({ title: 'z' })
  })
})

describe('casts', () => {
  test('primitive casts', () => {
    const post = loaded({ votes: '12', rating: '4.5', amount: 3, code: 42, active: 1, id: '7' })
    expect([post.getAttribute('votes'), post.getAttribute('rating'), post.getAttribute('amount'), post.getAttribute('code')]).toEqual([12, 4.5, '3.00', '42'])
    expect(post.getAttribute('active')).toBe(true)
    expect(loaded({ active: '0' }).getAttribute('active')).toBe(false)
    expect(post.id).toBe(7)
    expect(loaded({ votes: null }).getAttribute('votes')).toBeNull()
  })

  test('an unknown cast string throws InvalidCastError on read and write', () => {
    const model = new Misconfigured().setRawAttributes({ price: '5', rate: '1.5' }, true)
    expect(() => model.getAttribute('price')).toThrow(InvalidCastError)
    expect(() => model.getAttribute('price')).toThrow('Call to undefined cast [money] on column [price] in model [Misconfigured].')
    expect(() => model.setAttribute('price', 5)).toThrow(InvalidCastError)
    expect(() => model.getAttribute('rate')).toThrow(InvalidCastError)
    expect(() => new Misconfigured().setRawAttributes({ price: null }, true).getAttribute('price')).toThrow(InvalidCastError)
  })

  test('json and collection casts decode on read and encode on write', () => {
    const post = new Post()
    post.meta = { views: 1, tags: ['a'] }
    expect(post.getAttributes().meta).toBe('{"views":1,"tags":["a"]}')
    expect(post.meta).toEqual({ views: 1, tags: ['a'] })
    post.setAttribute('tags', ['x', 'y'])
    expect(post.getAttribute<Collection<string>>('tags')).toBeInstanceOf(Collection)
    expect(post.getAttribute<Collection<string>>('tags').all()).toEqual(['x', 'y'])
  })

  test('dates are stored as UTC Y-m-d H:i:s and read back as Dates', () => {
    const post = new Post()
    post.published_at = new Date(Date.UTC(2026, 0, 2, 3, 4, 5, 678))
    expect(post.getAttributes().published_at).toBe('2026-01-02 03:04:05')
    expect(post.published_at?.toISOString()).toBe('2026-01-02T03:04:05.000Z')
    post.setAttribute('birthday', '2026-03-04 10:00:00')
    expect(post.getAttributes().birthday).toBe('2026-03-04')
    expect(post.getAttribute<Date>('birthday').toISOString()).toBe('2026-03-04T00:00:00.000Z')
    post.setAttribute('seen', 1_700_000_000)
    expect(post.getAttribute('seen')).toBe(1_700_000_000)
    expect(loaded({ created_at: '2026-01-01 00:00:00' }).getAttribute<Date>('created_at')).toBeInstanceOf(Date)
  })

  test('a number written to a date or datetime attribute is Unix seconds, as the timestamp cast', () => {
    const post = new Post()
    post.setAttribute('published_at', 1_767_225_600)
    expect(post.getAttributes().published_at).toBe('2026-01-01 00:00:00')
    expect(post.published_at?.toISOString()).toBe('2026-01-01T00:00:00.000Z')
    post.setAttribute('birthday', 1_767_229_200)
    expect(post.getAttributes().birthday).toBe('2026-01-01')
    post.setAttribute('seen', 1_767_225_600)
    expect(post.getAttributes().seen).toBe('2026-01-01 00:00:00')
    // guard: a number already stored (rows written before) still reads as milliseconds
    expect(loaded({ published_at: 1_767_225_600_000 }).published_at?.toISOString()).toBe('2026-01-01T00:00:00.000Z')
  })

  test('enum casts accept only the enum\'s values', () => {
    const post = new Post()
    post.setAttribute('status', Status.Live)
    expect(post.getAttribute('status')).toBe(Status.Live)
    expect(loaded({ priority: '2' }).getAttribute('priority')).toBe(Priority.High)
    expect(() => post.setAttribute('status', 'archived')).toThrow('"archived" is not a valid backing value for the cast of [status] on [Post].')
  })

  test('custom casts (CastsAttributes classes)', () => {
    const post = Post.make({ price: { cents: 1250 } })
    expect(post.getAttributes().price).toBe(1250)
    expect(post.getAttribute('price')).toEqual({ cents: 1250 })
    expect(loaded({ price: null }).getAttribute('price')).toBeNull()
  })
})

describe('accessors and mutators', () => {
  test('get<Name>Attribute and set<Name>Attribute methods', () => {
    const post = Post.make({ title: '  Spaced  ', body: 'Lorem ipsum' })
    expect(post.title).toBe('Spaced')
    expect(post.excerpt).toBe('Lorem')
    expect(post.hasGetMutator('excerpt')).toBe(true)
    expect(post.hasSetMutator('title')).toBe(true)
  })
})

describe('dirty tracking (Review Focus #5)', () => {
  test('a freshly loaded model is clean', () => {
    const post = loaded({ id: 1, title: 'A', votes: 5 })
    expect(post.isDirty()).toBe(false)
    expect(post.getDirty()).toEqual({})
  })

  test('values that only change representation are not dirty', () => {
    const post = loaded({ id: 1, active: 1, votes: '5', published_at: '2026-01-02 03:04:05', meta: '{"views": 1, "tags": []}' })
    post.setAttribute('active', true)
    post.setAttribute('votes', 5)
    post.published_at = new Date(Date.UTC(2026, 0, 2, 3, 4, 5))
    post.meta = { views: 1, tags: [] }
    expect(post.getDirty()).toEqual({})
  })

  test('real changes are dirty, including json changed in place', () => {
    const post = loaded({ id: 1, title: 'A', meta: '{"views":1,"tags":[]}' })
    post.meta!.views++
    expect(post.getDirty()).toEqual({ meta: '{"views":2,"tags":[]}' })
    post.title = 'B'
    expect(post.isDirty('title')).toBe(true)
    expect(post.isDirty('body')).toBe(false)
    expect(post.isClean('body')).toBe(true)
    expect(post.getOriginal('title')).toBe('A')
    expect(post.getOriginal<{ views: number }>('meta').views).toBe(1)
    expect(post.getRawOriginal('meta')).toBe('{"views":1,"tags":[]}')
  })

  test('syncChanges() records what changed; syncOriginal() makes the model clean', () => {
    const post = loaded({ id: 1, title: 'A' })
    post.title = 'B'
    post.syncChanges()
    post.syncOriginal()
    expect(post.wasChanged('title')).toBe(true)
    expect(post.getChanges()).toEqual({ title: 'B' })
    expect(post.isDirty()).toBe(false)
  })

  test('getOriginal() on a json cast never aliases the live attribute, even read before any other access', () => {
    const post = loaded({ id: 1, meta: '{"views":1,"tags":[]}' })
    const original = post.getOriginal<{ views: number }>('meta')
    post.meta!.views++
    expect(original.views).toBe(1)
    expect(post.getOriginal<{ views: number }>('meta').views).toBe(1)
    expect(post.isDirty('meta')).toBe(true)
  })
})

describe('serialization', () => {
  test('toArray()/toJSON() apply casts, accessors, appends and hidden, and use Laravel\'s date format', () => {
    const post = loaded({ id: 1, title: 'Hello', body: 'Lorem ipsum', secret: 's3cret', meta: '{"views":3,"tags":[]}', published_at: '2026-01-02 03:04:05', active: 1 })
    expect(post.toArray()).toEqual({
      id: 1,
      title: 'Hello',
      body: 'Lorem ipsum',
      meta: { views: 3, tags: [] },
      published_at: '2026-01-02T03:04:05.000000Z',
      active: true,
      excerpt: 'Lorem',
    })
    expect(JSON.parse(JSON.stringify(post)).excerpt).toBe('Lorem')
  })

  test('makeHidden, makeVisible, setVisible and append work per instance', () => {
    const post = loaded({ id: 1, title: 'Hello', secret: 's' })
    expect(Object.keys(post.makeVisible('secret').makeHidden('title').toArray())).toEqual(['id', 'secret', 'excerpt'])
    expect(loaded({ id: 1, title: 'x' }).setVisible(['title']).toArray()).toEqual({ title: 'x' })
    expect(loaded({ id: 1 }).setAppends([]).append('excerpt').toArray()).toEqual({ id: 1, excerpt: '' })
  })

  test('loaded relations are serialized under snake_case names', () => {
    const post = loaded({ id: 1 }).setAppends([])
    post.setRelation('authorProfile', loaded({ id: 2 }).setAppends([]))
    post.setRelation('comments', new Collection([loaded({ id: 3 }).setAppends([])]))
    post.setRelation('editor', null)
    expect(post.toArray()).toEqual({ id: 1, author_profile: { id: 2 }, comments: [{ id: 3 }], editor: null })
    expect(post.relationLoaded('comments')).toBe(true)
    expect(post.unsetRelation('comments').relationLoaded('comments')).toBe(false)
  })
})

describe('booting', () => {
  test('booted() runs once per class, on first use', () => {
    const calls: string[] = []
    class Booted extends Model {
      static override booted(): void {
        calls.push(this.name)
      }
    }
    new Booted()
    new Booted()
    Booted.prototypeInstance()
    expect(calls).toEqual(['Booted'])
  })

  test('CREATED_AT = null turns off that timestamp column', () => {
    class NoCreated extends Model {
      static override CREATED_AT = null
    }
    expect(new NoCreated().getCasts()).toEqual({ id: 'int', updated_at: 'datetime' })
  })
})
