import { Route } from '@orieljs/framework'
import { Live } from '@orieljs/live'
import { beforeEach, describe, expect, test } from 'vitest'
import { createPosts, Post } from './support/admin'
import { Board, MountBoard, MountPagedPosts, PostList, SelectablePosts } from './support/paginated'
import { LiveTest, postUpdate, snapshotOf } from './support/LiveTest'

const t = LiveTest.boot()

beforeEach(async () => {
  PostList.turns = []
  await createPosts(10)
  Route.get('/admin/posts', PostList)
  Route.get('/board', Board)
  Route.get('/mount-board', MountBoard)
  Route.get('/selectable', SelectablePosts)
  Route.get('/plain', async () => String((await Post.orderBy('id').paginate(3)).currentPage()))
})

const meta = (html: string) => / class="meta">([^<]*)</.exec(html)?.[1]
const titles = (html: string) => [...html.matchAll(/<li>([^<]*)<\/li>/g)].map((match) => match[1])
type Updated = { components: Array<{ snapshot: string; effects: { html: string } }> }

describe('WithPagination', () => {
  test('page starts at 1, and paginate() in render() shows the component\'s page', async () => {
    const list = await Live.test(PostList)
    list.assertSet('page', 1)
    expect(titles(list.html())).toEqual(['Post 1', 'Post 2', 'Post 3'])
    expect(meta(list.html())).toBe('page 1 of 4, next http://localhost?page=2')
  })

  test('nextPage(), previousPage(), gotoPage(), setPage() and resetPage() move the page, and paginate() follows', async () => {
    const list = await Live.test(PostList)
    await list.call('nextPage')
    list.assertSet('page', 2)
    expect(titles(list.html())).toEqual(['Post 4', 'Post 5', 'Post 6'])
    await list.call('gotoPage', 4)
    expect(titles(list.html())).toEqual(['Post 10'])
    await list.call('previousPage')
    list.assertSet('page', 3)
    await list.call('setPage', 2)
    list.assertSet('page', 2)
    await list.call('resetPage')
    list.assertSet('page', 1)
    await list.call('previousPage')
    list.assertSet('page', 1)
  })

  test('updatingPage() and updatedPage() run around every page change', async () => {
    const list = await Live.test(PostList)
    await list.call('nextPage')
    await list.call('gotoPage', 4)
    expect(PostList.turns).toEqual(['updating:1->2', 'updated:2', 'updating:2->4', 'updated:4'])
  })

  test('a page from the browser is read as a page number: anything else is page 1', async () => {
    const list = await Live.test(PostList)
    for (const [page, expected] of [['3', 3], [2.9, 2], ['abc', 1], [-4, 1], [0, 1], [null, 1], [{}, 1]] as const) {
      await list.call('gotoPage', page)
      list.assertSet('page', expected)
    }
    // Set directly (o:model="page"), the field holds what the browser sent; render reads it as page 1 and keeps 1.
    await list.set('page', 'x')
    expect(meta(list.html())).toBe('page 1 of 4, next http://localhost?page=2')
    list.assertSet('page', 1)
  })

  test('resetPage() in updatedSearch() starts a new search on page 1', async () => {
    const list = await Live.test(PostList)
    await list.call('gotoPage', 3)
    await list.set('search', '1')
    list.assertSet('page', 1)
    expect(titles(list.html())).toEqual(['Post 1', 'Post 10'])
  })

  test('a start page can be given at mount, like any public field', async () => {
    const list = await Live.test(PostList, { page: 2 })
    expect(titles(list.html())).toEqual(['Post 4', 'Post 5', 'Post 6'])
  })

  test("the links are built on the page's URL, not on the update endpoint", async () => {
    const response = await t.get('/admin/posts')
    expect(meta(response.content)).toBe('page 1 of 4, next http://localhost/admin/posts?page=2')
    const update = await postUpdate(t, { snapshot: snapshotOf(response.content), calls: [{ method: 'nextPage' }] })
    const html = (update.json() as { components: Array<{ effects: { html: string } }> }).components[0]!.effects.html
    expect(meta(html)).toBe('page 2 of 4, next http://localhost/admin/posts?page=3')
  })

  test("an action that reads a @Computed paginator first sees the component's page, and the render shows it on the page's URL", async () => {
    const response = await t.get('/selectable')
    const moved = await postUpdate(t, { snapshot: snapshotOf(response.content), calls: [{ method: 'gotoPage', params: [3] }] })
    const update = await postUpdate(t, { snapshot: (moved.json() as Updated).components[0]!.snapshot, calls: [{ method: 'selectPage' }] })
    const html = (update.json() as Updated).components[0]!.effects.html
    expect(/ class="selected">([^<]*)</.exec(html)?.[1]).toBe('selected 7, 8, 9')
    expect(titles(html)).toEqual(['Post 7', 'Post 8', 'Post 9'])
    expect(meta(html)).toBe('page 3 of 4, next http://localhost/selectable?page=4')
  })

  test("paginate() in mount() reads the component's page, given at mount", async () => {
    const list = await Live.test(MountPagedPosts, { page: 2 })
    expect(list.get('seen')).toBe('page 2 at http://localhost: Post 4, Post 5, Post 6')
  })

  test('?page= in the address bar is not read: the component starts on page 1', async () => {
    expect(meta((await t.get('/admin/posts?page=3')).content)).toBe('page 1 of 4, next http://localhost/admin/posts?page=2')
  })

  test('nested components each paginate with their own state; a plain one reads the request', async () => {
    const html = (await t.get('/board?page=2')).content
    expect(/ class="board">([^<]*)</.exec(html)?.[1]).toBe('board page 1: Post 1, Post 2, Post 3, Post 4, Post 5')
    expect(meta(html)).toBe('page 1 of 4, next http://localhost/board?page=2')
    expect(/ class="plain">([^<]*)</.exec(html)?.[1]).toBe('plain page 2 at http://localhost/board')
    expect(/ class="after">([^<]*)</.exec(html)?.[1]).toBe('after the children, board page 1')
  })

  test("a child's mount() paginates with the request, not its paginated parent's page, and the parent keeps its page", async () => {
    const html = (await t.get('/mount-board?page=3')).content
    expect(/ class="board">([^<]*)</.exec(html)?.[1]).toBe('board page 2')
    expect(/ class="mounted">([^<]*)</.exec(html)?.[1]).toBe('mounted on page 3 at http://localhost/mount-board')
    expect(/ class="after">([^<]*)</.exec(html)?.[1]).toBe('after the children, board page 2')
    expect(snapshotOf(html).data.page).toBe(2)
  })

  test('outside a Live render, paginate() reads the request as before', async () => {
    ;(await t.get('/plain?page=2')).assertSee('2')
  })
})
