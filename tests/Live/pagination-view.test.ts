import { CursorPaginator, LengthAwarePaginator, Paginator, Route } from '@orieljs/framework'
import { Live, LiveError, Pagination } from '@orieljs/live'
import { beforeEach, describe, expect, test } from 'vitest'
import { createPosts } from './support/admin'
import { PagedPosts } from './support/paginated'
import { LiveTest, postUpdate, snapshotOf } from './support/LiveTest'

const t = LiveTest.boot()

/** A length-aware paginator on `page` of `last` pages (paginate()). */
const pages = (page: number, last: number) => new LengthAwarePaginator([], last * 10, 10, page)

/** The page buttons, in order: '[2]' is the current page, '...' a gap. */
function labels(html: string): string[] {
  return [...html.matchAll(/<button([^>]*)>([^<]*)<\/button>|<span aria-hidden="true">([^<]*)<\/span>/g)].map(([, attributes, label, gap]) =>
    gap ?? (attributes!.includes('aria-current="page"') ? `[${label}]` : label!),
  )
}

describe('<Pagination>', () => {
  test('renders Previous, the page buttons and Next as Live actions', () => {
    expect(Pagination({ paginator: pages(2, 3) }).toHtml()).toBe(
      '<nav aria-label="Pagination">' +
        '<button type="button" class="btn btn-secondary" o:click="previousPage">« Previous</button>' +
        '<button type="button" class="btn btn-secondary" aria-label="Go to page 1" o:click="gotoPage(1)">1</button>' +
        '<button type="button" class="btn" aria-current="page" disabled>2</button>' +
        '<button type="button" class="btn btn-secondary" aria-label="Go to page 3" o:click="gotoPage(3)">3</button>' +
        '<button type="button" class="btn btn-secondary" o:click="nextPage">Next »</button>' +
        '</nav>',
    )
  })

  test("the defaults keep the kits' classes", () => {
    const html = Pagination({ paginator: pages(2, 3) }).toHtml()

    expect(html).toContain('<button type="button" class="btn btn-secondary" o:click="previousPage">')
    expect(html).toContain('<button type="button" class="btn" aria-current="page" disabled>2</button>')
  })

  test('buttonClass and currentClass replace them', () => {
    const html = Pagination({ paginator: pages(2, 3), buttonClass: 'pager', currentClass: 'pager is-current' }).toHtml()

    expect(html).toBe(
      '<nav aria-label="Pagination">' +
        '<button type="button" class="pager" o:click="previousPage">« Previous</button>' +
        '<button type="button" class="pager" aria-label="Go to page 1" o:click="gotoPage(1)">1</button>' +
        '<button type="button" class="pager is-current" aria-current="page" disabled>2</button>' +
        '<button type="button" class="pager" aria-label="Go to page 3" o:click="gotoPage(3)">3</button>' +
        '<button type="button" class="pager" o:click="nextPage">Next »</button>' +
        '</nav>',
    )
  })

  test('an empty class leaves the attribute out', () => {
    const html = Pagination({ paginator: pages(2, 3), buttonClass: '', currentClass: '' }).toHtml()

    expect(html).not.toContain('class=')
    expect(html).toContain('<button type="button" aria-current="page" disabled>2</button>')
    expect(html).toContain('<button type="button" o:click="previousPage">')
  })

  test('a class with a quote is escaped', () => {
    const html = Pagination({ paginator: pages(2, 3), buttonClass: 'a"b', currentClass: 'c"d' }).toHtml()

    expect(html).not.toContain('a"b')
    expect(html).not.toContain('c"d')
    expect(html).toContain('class="a&quot;b"')
    expect(html).toContain('class="c&quot;d"')
  })

  test('the ends are disabled on the first and the last page', () => {
    const first = Pagination({ paginator: pages(1, 2) }).toHtml()
    expect(first).toContain('<button type="button" class="btn btn-secondary" disabled>« Previous</button>')
    expect(first).toContain('o:click="nextPage"')
    const last = Pagination({ paginator: pages(2, 2) }).toHtml()
    expect(last).toContain('o:click="previousPage"')
    expect(last).toContain('<button type="button" class="btn btn-secondary" disabled>Next »</button>')
  })

  test("shows Laravel's window of pages, with gaps", () => {
    expect(labels(Pagination({ paginator: pages(2, 20) }).toHtml())).toEqual(['« Previous', '1', '[2]', '3', '4', '5', '6', '7', '8', '9', '10', '...', '19', '20', 'Next »'])
    expect(labels(Pagination({ paginator: pages(10, 20) }).toHtml())).toEqual(['« Previous', '1', '2', '...', '7', '8', '9', '[10]', '11', '12', '13', '...', '19', '20', 'Next »'])
    expect(labels(Pagination({ paginator: pages(19, 20) }).toHtml())).toEqual(['« Previous', '1', '2', '...', '11', '12', '13', '14', '15', '16', '17', '18', '[19]', '20', 'Next »'])
    expect(labels(Pagination({ paginator: pages(7, 13) }).toHtml())).toHaveLength(15)
    expect(labels(Pagination({ paginator: pages(10, 20).onEachSide(1) }).toHtml())).toEqual(['« Previous', '1', '2', '...', '9', '[10]', '11', '...', '19', '20', 'Next »'])
  })

  test("shows the same window of pages as the paginator's own links", () => {
    for (const last of [2, 5, 13, 14, 15, 20, 40]) {
      for (let current = 1; current <= last + 1; current++) {
        for (const onEachSide of [0, 1, 3]) {
          const paginator = new LengthAwarePaginator([], last * 10, 10, current).onEachSide(onEachSide)
          const html = Pagination({ paginator }).toHtml()
          if (html === '') continue
          const window = labels(html).slice(1, -1).map((label) => label.replace(/^\[(\d+)\]$/, '$1'))
          const links = paginator.linkCollection().slice(1, -1).map((link) => link.label)
          expect(window, `page ${current} of ${last}, ${onEachSide} on each side`).toEqual(links)
        }
      }
    }
  })

  test('a simple paginator (simplePaginate()) gets Previous and Next only', () => {
    const html = Pagination({ paginator: new Paginator([1, 2, 3], 2, 2) }).toHtml()
    expect(labels(html)).toEqual(['« Previous', 'Next »'])
    expect(html).toContain('o:click="previousPage"')
    expect(html).toContain('o:click="nextPage"')
  })

  test('renders nothing when everything fits on one page', () => {
    expect(Pagination({ paginator: pages(1, 1) }).toHtml()).toBe('')
    expect(Pagination({ paginator: new Paginator([1], 2, 1) }).toHtml()).toBe('')
  })

  test('a page past the last one (its rows were deleted) still lets the user go back', () => {
    expect(labels(Pagination({ paginator: pages(3, 2) }).toHtml())).toEqual(['« Previous', '1', '2', 'Next »'])
  })

  test('a cursor paginator is refused: its pages are cursors, not page numbers', () => {
    const cursor = new CursorPaginator([1, 2, 3], 2, undefined, { parameters: ['id'] })
    expect(() => Pagination({ paginator: cursor as never })).toThrow(LiveError)
  })

  test('class sets the nav classes, escaped', () => {
    expect(Pagination({ paginator: pages(1, 2), class: 'flex gap-2 "x"' }).toHtml()).toMatch(/^<nav aria-label="Pagination" class="flex gap-2 &quot;x&quot;">/)
  })
})

describe('<Pagination> in a WithPagination component', () => {
  beforeEach(async () => {
    await createPosts(10)
    Route.get('/admin/posts', PagedPosts)
  })

  test('renders in TSX, and its buttons move the page', async () => {
    const response = await t.get('/admin/posts')
    expect(labels(response.content)).toEqual(['« Previous', '[1]', '2', '3', '4', 'Next »'])
    expect(response.content).toContain('<nav aria-label="Pagination" class="flex gap-2">')
    const update = await postUpdate(t, { snapshot: snapshotOf(response.content), calls: [{ method: 'gotoPage', params: [3] }] })
    const html = (update.json() as { components: Array<{ effects: { html: string } }> }).components[0]!.effects.html
    expect(labels(html)).toEqual(['« Previous', '1', '2', '[3]', '4', 'Next »'])
    expect(html).toContain('<li>Post 7</li>')
  })

  test('Live.test() sees the same controls', async () => {
    const posts = await Live.test(PagedPosts)
    await posts.call('nextPage')
    posts.assertSeeHtml('<button type="button" class="btn" aria-current="page" disabled>2</button>')
  })
})
