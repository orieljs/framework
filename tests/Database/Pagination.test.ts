import { Collection } from '@orieljs/collections'
import { AbstractPaginator, Connection, Cursor, EloquentCollection, LengthAwarePaginator, Model } from '@orieljs/database'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { describeEachDriver, idColumn, q } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

afterEach(() => AbstractPaginator.resetResolvers())

describe('LengthAwarePaginator links (Laravel UrlWindow, 3 on each side)', () => {
  const labels = (currentPage: number, lastPage: number) =>
    new LengthAwarePaginator([], lastPage * 10, 10, currentPage).linkCollection().map((link) => link.label)

  test('13 pages or fewer: every page', () => {
    expect(labels(1, 3)).toEqual(['« Previous', '1', '2', '3', 'Next »'])
    expect(labels(7, 13)).toHaveLength(15)
  })

  test('near the start, in the middle and near the end', () => {
    expect(labels(2, 20)).toEqual(['« Previous', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '...', '19', '20', 'Next »'])
    expect(labels(10, 20)).toEqual(['« Previous', '1', '2', '...', '7', '8', '9', '10', '11', '12', '13', '...', '19', '20', 'Next »'])
    expect(labels(19, 20)).toEqual(['« Previous', '1', '2', '...', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', 'Next »'])
  })

  test('the Previous and Next labels are plain characters, not HTML entities, so a page renders them as text', () => {
    const links = new LengthAwarePaginator([], 30, 10, 2).linkCollection()
    expect([links[0]!.label, links.at(-1)!.label]).toEqual(['\u00AB Previous', 'Next \u00BB'])
    expect(JSON.stringify(links)).not.toMatch(/&\w+;/)
  })

  test('the current page is active and the edges have no URL', () => {
    const links = new LengthAwarePaginator([], 30, 10, 1).linkCollection()
    expect(links[0]).toEqual({ url: null, label: '« Previous', active: false })
    expect(links[1]).toEqual({ url: '/?page=1', label: '1', active: true })
    expect(links.at(-1)).toEqual({ url: '/?page=2', label: 'Next »', active: false })
  })
})

describe('Cursor', () => {
  test('encodes as URL-safe base64 JSON, like Laravel', () => {
    expect(new Cursor({ id: 5 }).encode()).toBe('eyJpZCI6NSwiX3BvaW50c1RvTmV4dEl0ZW1zIjp0cnVlfQ')
    expect(Cursor.fromEncoded('eyJpZCI6NSwiX3BvaW50c1RvTmV4dEl0ZW1zIjp0cnVlfQ')?.toArray()).toEqual({ id: 5, _pointsToNextItems: true })
  })

  test('malformed cursors are ignored', () => {
    expect(Cursor.fromEncoded('not a cursor')).toBeUndefined()
    expect(Cursor.fromEncoded(Buffer.from('[1]').toString('base64'))).toBeUndefined()
    expect(Cursor.fromEncoded(undefined)).toBeUndefined()
    expect(() => new Cursor({ id: 1 }).parameter('name')).toThrow('Unable to find parameter [name] in pagination item.')
  })
})

describeEachDriver('pagination and chunking', (driver, config) => {
  let db: Connection
  const items = () => db.table<{ id: number; name: string; votes: number }>('pag_items')
  // id → votes: 1:3, 2:1, 3:3, 4:2, 5:1, 6:3, 7:2
  const seed = [3, 1, 3, 2, 1, 3, 2].map((votes, i) => ({ name: String.fromCharCode(97 + i), votes }))

  beforeAll(async () => {
    db = new Connection(driver, config())
    await db.statement(`drop table if exists ${q(driver, 'pag_items')}`)
    await db.statement(`create table ${q(driver, 'pag_items')} (${idColumn(driver)}, ${q(driver, 'name')} varchar(20) not null, ${q(driver, 'votes')} integer not null)`)
  })
  afterAll(async () => {
    await db.statement(`drop table if exists ${q(driver, 'pag_items')}`)
    await db.disconnect()
  })
  beforeEach(async () => {
    await items().truncate()
    await items().insert(seed)
  })

  test('paginate() returns Laravel\'s JSON shape', async () => {
    const page = await items().orderBy('id').paginate(3, ['id', 'name'], 'page', 2)
    expect(page.toJSON()).toEqual({
      current_page: 2,
      data: [{ id: 4, name: 'd' }, { id: 5, name: 'e' }, { id: 6, name: 'f' }],
      first_page_url: '/?page=1',
      from: 4,
      last_page: 3,
      last_page_url: '/?page=3',
      links: [
        { url: '/?page=1', label: '« Previous', active: false },
        { url: '/?page=1', label: '1', active: false },
        { url: '/?page=2', label: '2', active: true },
        { url: '/?page=3', label: '3', active: false },
        { url: '/?page=3', label: 'Next »', active: false },
      ],
      next_page_url: '/?page=3',
      path: '/',
      per_page: 3,
      prev_page_url: '/?page=1',
      to: 6,
      total: 7,
    })
    expect(JSON.parse(page.toJson()).total).toBe(7)
    expect([...page].map((row) => row.id)).toEqual([4, 5, 6])
  })

  test('a page past the end is empty, with null from/to', async () => {
    const page = await items().orderBy('id').paginate(3, ['*'], 'page', 5)
    expect(page.items()).toEqual([])
    expect(page.toArray()).toMatchObject({ current_page: 5, from: null, to: null, last_page: 3, next_page_url: null, prev_page_url: '/?page=4' })
  })

  test('the page, path and query string come from the resolvers (the current request)', async () => {
    AbstractPaginator.currentPageResolver = (pageName) => (pageName === 'page' ? 2 : 1)
    AbstractPaginator.currentPathResolver = () => 'https://example.com/items/'
    AbstractPaginator.queryStringResolver = () => ({ sort: 'name', page: '2' })
    const page = (await items().orderBy('id').paginate(3)).withQueryString().appends('tags', ['a', 'b']).fragment('list')
    expect(page.currentPage()).toBe(2)
    expect(page.path()).toBe('https://example.com/items')
    expect(page.nextPageUrl()).toBe('https://example.com/items?sort=name&page=3&tags%5B0%5D=a&tags%5B1%5D=b#list')
  })

  test('grouped queries count the groups', async () => {
    const page = await items().select('votes').groupBy('votes').orderBy('votes').paginate(2)
    expect(page.total()).toBe(3)
    expect(page.items()).toEqual([{ votes: 1 }, { votes: 2 }])
  })

  test('simplePaginate() only knows whether there is a next page', async () => {
    const first = await items().orderBy('id').simplePaginate(3)
    expect(first.toJSON()).toEqual({
      current_page: 1,
      current_page_url: '/?page=1',
      data: seed.slice(0, 3).map((row, i) => ({ id: i + 1, ...row })),
      first_page_url: '/?page=1',
      from: 1,
      next_page_url: '/?page=2',
      path: '/',
      per_page: 3,
      prev_page_url: null,
      to: 3,
    })
    const last = await items().orderBy('id').simplePaginate(3, ['id'], 'page', 3)
    expect(last.items()).toEqual([{ id: 7 }])
    expect(last.hasMorePages()).toBe(false)
    expect(last.nextPageUrl()).toBeNull()
  })

  test('cursorPaginate() walks forwards and backwards over multi-column orders', async () => {
    const query = () => items().orderBy('votes', 'desc').orderBy('id')
    const ids = (page: { items(): Array<{ id: number }> }) => page.items().map((row) => row.id)

    const first = await query().cursorPaginate(3)
    expect(ids(first)).toEqual([1, 3, 6])
    const json = first.toJSON()
    expect(json).toEqual({
      data: expect.any(Array),
      path: '/',
      per_page: 3,
      next_cursor: expect.any(String),
      next_page_url: `/?cursor=${String(json.next_cursor)}`,
      prev_cursor: null,
      prev_page_url: null,
    })
    expect(Cursor.fromEncoded(json.next_cursor)?.toArray()).toEqual({ votes: 3, id: 6, _pointsToNextItems: true })

    const second = await query().cursorPaginate(3, ['*'], 'cursor', first.nextCursor())
    expect(ids(second)).toEqual([4, 7, 2])
    const third = await query().cursorPaginate(3, ['*'], 'cursor', second.nextCursor())
    expect(ids(third)).toEqual([5])
    expect(third.nextCursor()).toBeUndefined()

    const back = await query().cursorPaginate(3, ['*'], 'cursor', third.previousCursor())
    expect(ids(back)).toEqual([4, 7, 2])
    const start = await query().cursorPaginate(3, ['*'], 'cursor', back.previousCursor())
    expect(ids(start)).toEqual([1, 3, 6])
    expect(start.previousCursor()).toBeUndefined()
  })

  test('cursorPaginate() reads ?cursor= through the resolver and needs an order', async () => {
    const encoded = new Cursor({ id: 5 }).encode()
    AbstractPaginator.currentCursorResolver = (name) => (name === 'cursor' ? encoded : undefined)
    expect((await items().orderBy('id').cursorPaginate(5)).items().map((row) => row.id)).toEqual([6, 7])
    await expect(items().cursorPaginate(5)).rejects.toThrow('You must specify an orderBy clause when using this function.')
  })

  test('chunk() pages through the query and stops when the callback returns false', async () => {
    const seen: Array<[number, number[]]> = []
    expect(await items().orderBy('id').chunk(3, (rows, page) => void seen.push([page, rows.all().map((r) => r.id)]))).toBe(true)
    expect(seen).toEqual([[1, [1, 2, 3]], [2, [4, 5, 6]], [3, [7]]])

    let calls = 0
    expect(await items().orderBy('id').chunk(3, () => (calls++, false))).toBe(false)
    expect(calls).toBe(1)
    await expect(items().chunk(3, () => undefined)).rejects.toThrow('You must specify an orderBy clause when using this function.')
  })

  test('chunkById() is safe when the callback deletes the rows it gets', async () => {
    await items().chunkById(2, async (rows) => {
      await items().whereIn('id', rows.all().map((row) => row.id)).delete()
    })
    expect(await items().count()).toBe(0)
  })

  test('each() visits every row; returning false stops', async () => {
    const names: string[] = []
    await items().orderBy('id').each((row) => void names.push(row.name), 2)
    expect(names.join('')).toBe('abcdefg')
    const some: string[] = []
    await items().orderBy('id').each((row) => (some.push(row.name), row.name !== 'c'), 2)
    expect(some.join('')).toBe('abc')
  })

  test('lazy() runs one query per chunk, only as far as it is iterated', async () => {
    db.enableQueryLog()
    db.flushQueryLog()
    const lazy = items().orderBy('id').lazy(3)
    expect(db.getQueryLog()).toHaveLength(0)
    const firstFour = await lazy.take(4).collect()
    expect(firstFour.all().map((row) => row.name).join('')).toBe('abcd')
    expect(db.getQueryLog()).toHaveLength(2)
    db.flushQueryLog()
    expect((await items().orderBy('id').lazy(3).collect()).count()).toBe(7)
    expect(db.getQueryLog()).toHaveLength(3)
    db.disableQueryLog()
    const byId = await items().lazyById(2).map((row) => row.id).collect()
    expect(byId.all()).toEqual([1, 2, 3, 4, 5, 6, 7])
  })
})

class PagPost extends Model {
  declare title: string
  protected override table = 'pag_posts'
  protected override fillable = ['title']
  override timestamps = false
}

describeEachDriver('Eloquent paginators', (driver, config) => {
  let t: TestDatabase
  const titles = (collection: Iterable<PagPost>) => [...collection].map((post) => post.title)

  beforeAll(async () => {
    t = useDatabase(driver, config())
    await t.schema.dropIfExists('pag_posts')
    await t.schema.create('pag_posts', (table) => {
      table.id()
      table.string('title')
    })
    for (const title of ['a', 'b', 'c', 'd', 'e']) await PagPost.create({ title })
  })
  afterAll(async () => {
    await t.schema.dropIfExists('pag_posts')
    await t.close()
  })

  test("an Eloquent query's paginators hold an Eloquent collection; items() stays an array", async () => {
    const pages = await PagPost.query().orderBy('id').paginate(2)
    const simple = await PagPost.query().orderBy('id').simplePaginate(2, ['*'], 'page', 2)
    const first = await PagPost.query().orderBy('id').cursorPaginate(2)
    const second = await PagPost.query().orderBy('id').cursorPaginate(2, ['*'], 'cursor', first.nextCursor())
    const back = await PagPost.query().orderBy('id').cursorPaginate(2, ['*'], 'cursor', second.previousCursor())
    for (const paginator of [pages, simple, first, second, back]) {
      expect(paginator.getCollection()).toBeInstanceOf(EloquentCollection)
      expect(Array.isArray(paginator.items())).toBe(true)
    }
    expect([titles(pages.getCollection()), titles(simple.getCollection()), titles(second.getCollection()), titles(back.getCollection())]).toEqual([
      ['a', 'b'],
      ['c', 'd'],
      ['c', 'd'],
      ['a', 'b'],
    ])
    expect(await pages.getCollection().toQuery().count()).toBe(2)
  })

  test("a query builder's paginator holds a plain Collection", async () => {
    const pages = await t.db.table('pag_posts').orderBy('id').paginate(2)
    expect(pages.getCollection().constructor).toBe(Collection)
  })

  test('through() to plain objects gives a plain Collection', async () => {
    const pages = (await PagPost.query().orderBy('id').paginate(2)).through((post) => ({ title: post.title }))
    expect(pages.getCollection().constructor).toBe(Collection)
    expect(pages.items()).toEqual([{ title: 'a' }, { title: 'b' }])
  })
})
