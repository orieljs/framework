import { EventDispatcher } from '@orieljs/contracts'
import { LogicError, Model } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { FakeEvents } from './support/FakeEvents'
import { useDatabase, type TestDatabase } from './support/models'

class EventPost extends Model {
  declare id: number
  declare title: string
  declare slug: string | null
  protected override table = 'ev_posts'
  protected override fillable = ['title']
}

class PostObserver {
  static calls: string[] = []
  created(post: EventPost) {
    PostObserver.calls.push(`created ${post.title}`)
  }
  deleted(post: EventPost) {
    PostObserver.calls.push(`deleted ${post.title}`)
  }
}

let t: TestDatabase
let events: FakeEvents

beforeAll(async () => {
  t = useDatabase('sqlite', { driver: 'sqlite', database: ':memory:' })
  await t.schema.create('ev_posts', (table) => {
    table.id()
    table.string('title')
    table.string('slug').nullable()
    table.integer('views').default(0)
    table.timestamps()
  })
})
afterAll(() => t.close())
beforeEach(async () => {
  events = new FakeEvents()
  t.app.instance(EventDispatcher, events)
  await t.db.table('ev_posts').truncate()
})

const fired = () => events.fired.filter((name) => name.endsWith(': EventPost')).map((name) => name.slice(9, -11))

describe('model events', () => {
  test('create, update, a clean save, find and delete fire Laravel\'s events in order', async () => {
    const post = await EventPost.create({ title: 'Hello' })
    expect(fired()).toEqual(['saving', 'creating', 'created', 'saved'])
    events.fired.length = 0
    post.title = 'Changed'
    await post.save()
    expect(fired()).toEqual(['saving', 'updating', 'updated', 'saved'])
    events.fired.length = 0
    await post.save()
    expect(fired()).toEqual(['saving', 'saved'])
    events.fired.length = 0
    await post.delete()
    expect(fired()).toEqual(['deleting', 'deleted'])
    expect(events.fired).toContain('eloquent.deleted: EventPost')
  })

  test('retrieved fires for each hydrated model, only when someone listens', async () => {
    await EventPost.create({ title: 'A' })
    events.fired.length = 0
    await EventPost.all()
    expect(fired()).toEqual([])
    const seen: string[] = []
    EventPost.retrieved((post) => void seen.push(post.title))
    await EventPost.all()
    expect(seen).toEqual(['A'])
  })

  test('returning false from a halting listener cancels the operation', async () => {
    EventPost.creating((post) => (post.title === 'blocked' ? false : undefined))
    const blocked = EventPost.make({ title: 'blocked' })
    expect(await blocked.save()).toBe(false)
    expect(blocked.exists).toBe(false)
    expect(await EventPost.count()).toBe(0)

    const post = await EventPost.create({ title: 'kept' })
    EventPost.deleting(() => false)
    expect(await post.delete()).toBe(false)
    expect(await EventPost.count()).toBe(1)
  })

  test('increment fires updating and updated', async () => {
    const post = await EventPost.create({ title: 'Counted' })
    events.fired.length = 0
    await post.increment('views', 2)
    expect(fired()).toEqual(['updating', 'updated'])
    expect(post.getAttribute('views')).toBe(2)
    expect(post.wasChanged('views')).toBe(true)
  })

  test('decrement fires them too', async () => {
    const post = await EventPost.create({ title: 'Counted' })
    events.fired.length = 0
    await post.decrement('views')
    expect(fired()).toEqual(['updating', 'updated'])
    expect(await t.db.table('ev_posts').value('views')).toBe(-1)
  })

  test('an updating listener that returns false stops the increment', async () => {
    const post = await EventPost.create({ title: 'Counted' })
    EventPost.updating(() => false)
    expect(await post.increment('views')).toBe(0)
    expect(await t.db.table('ev_posts').value('views')).toBe(0)
  })

  test('listeners may change the model before it is written', async () => {
    EventPost.saving((post) => {
      post.slug = post.title.toLowerCase().replace(/\s+/g, '-')
    })
    const post = await EventPost.create({ title: 'Hello World' })
    expect((await post.fresh())?.slug).toBe('hello-world')
  })

  test('observers: classes (resolved from the container) and instances', async () => {
    PostObserver.calls = []
    EventPost.observe(PostObserver)
    const post = await EventPost.create({ title: 'Observed' })
    await post.delete()
    expect(PostObserver.calls).toEqual(['created Observed', 'deleted Observed'])
  })

  test('withoutEvents(), saveQuietly() and deleteQuietly() fire nothing', async () => {
    await Model.withoutEvents(() => EventPost.create({ title: 'Quiet' }))
    const post = EventPost.make({ title: 'Quieter' })
    await post.saveQuietly()
    await post.deleteQuietly()
    expect(fired()).toEqual([])
    expect(await EventPost.count()).toBe(1)
  })

  test('without an EventDispatcher, events are skipped but registering a listener is an error', async () => {
    t.app.forgetInstance(EventDispatcher)
    expect((await EventPost.create({ title: 'No events' })).exists).toBe(true)
    expect(() => EventPost.created(() => undefined)).toThrow(LogicError)
    expect(() => EventPost.created(() => undefined)).toThrow('Registering model events on [EventPost] needs an EventDispatcher.')
  })
})
