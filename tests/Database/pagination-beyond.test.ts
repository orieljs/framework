import { AbstractPaginator, LengthAwarePaginator, Model } from '@orieljs/database'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { useDatabase, type TestDatabase } from './support/models'

class BeyondPost extends Model {
  protected override table = 'beyond_posts'
  protected override guarded: string[] = []
  override timestamps = false
}

let t: TestDatabase

beforeAll(async () => {
  t = useDatabase('sqlite', { driver: 'sqlite', database: ':memory:' })
  await t.schema.create('beyond_posts', (table) => {
    table.id()
    table.string('title')
  })
})
afterAll(() => t.close())
beforeEach(async () => {
  await t.db.table('beyond_posts').truncate()
  for (const title of ['One', 'Two', 'Three']) await BeyondPost.create({ title })
})
afterEach(() => AbstractPaginator.resetResolvers())

describe('through()', () => {
  test('maps the items in place and returns the same paginator, its links and counts unchanged', async () => {
    const pages = await BeyondPost.query().orderBy('id').paginate(2)
    const mapped = pages.through((post, index) => `${index}:${String(post.getAttribute('title'))}`)
    expect(mapped).toBe(pages)
    expect(mapped.items()).toEqual(['0:One', '1:Two'])
    expect(mapped.toArray()).toMatchObject({ data: ['0:One', '1:Two'], total: 3, last_page: 2, next_page_url: '/?page=2' })
  })
})

describe("a page past the last (Laravel's paginator doesn't move it)", () => {
  test('paginate() keeps the page asked for, with no items and the real last page', async () => {
    const pages = await BeyondPost.query().orderBy('id').paginate(2, ['*'], 'page', 3)
    expect(pages.items()).toEqual([])
    expect(pages.currentPage()).toBe(3)
    expect(pages.lastPage()).toBe(2)
    expect(pages.total()).toBe(3)
    expect(pages.onLastPage()).toBe(true)
    expect(pages.hasMorePages()).toBe(false)
    expect(pages.toArray()).toMatchObject({ current_page: 3, from: null, to: null, last_page: 2, prev_page_url: '/?page=2', next_page_url: null })
  })

  test('the emptied last page: after its only row is deleted the page is empty, and lastPage() says where rows are', async () => {
    let pages = await BeyondPost.query().orderBy('id').paginate(2, ['*'], 'page', 2)
    expect(pages.items().map((post) => post.getAttribute('title'))).toEqual(['Three'])
    await pages.items()[0]!.delete()

    pages = await BeyondPost.query().orderBy('id').paginate(2, ['*'], 'page', 2)
    expect(pages.items()).toEqual([])
    expect([pages.currentPage(), pages.lastPage()]).toEqual([2, 1])
    expect(pages.linkCollection().map((link) => [link.label, link.active])).toEqual([['« Previous', false], ['1', false], ['Next »', false]])

    pages = await BeyondPost.query().orderBy('id').paginate(2, ['*'], 'page', pages.lastPage())
    expect(pages.items().map((post) => post.getAttribute('title'))).toEqual(['One', 'Two'])
  })

  test('simplePaginate() past the end is empty too, with no next page', async () => {
    const pages = await BeyondPost.query().orderBy('id').simplePaginate(2, ['*'], 'page', 5)
    expect(pages.items()).toEqual([])
    expect(pages.currentPage()).toBe(5)
    expect(pages.hasMorePages()).toBe(false)
  })

  test('a page below 1, or not a whole number, is page 1', () => {
    expect(new LengthAwarePaginator([], 3, 2, 0).currentPage()).toBe(1)
    expect(new LengthAwarePaginator([], 3, 2, 1.5).currentPage()).toBe(1)
  })
})
