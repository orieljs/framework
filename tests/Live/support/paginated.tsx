import { Live } from '@orieljs/framework'
import { Component, Computed, Pagination, WithPagination } from '@orieljs/live'
import { Post } from './admin'

/** The admin's post list: a search box and three posts a page (the blog's Live admin does this). */
export class PostList extends WithPagination(Component) {
  static turns: string[] = []

  search = ''

  updatedSearch() {
    this.resetPage()
  }

  updatingPage(page: number) {
    PostList.turns.push(`updating:${this.page}->${page}`)
  }

  updatedPage(page: number) {
    PostList.turns.push(`updated:${page}`)
  }

  async render() {
    const posts = await Post.where('title', 'like', `%${this.search}%`).orderBy('id').paginate(3)
    return (
      <div>
        <ul>
          {posts.items().map((post) => (
            <li>{post.title}</li>
          ))}
        </ul>
        <p class="meta">
          page {posts.currentPage()} of {posts.lastPage()}, next {posts.nextPageUrl() ?? 'none'}
        </p>
      </div>
    )
  }
}

/** Not paginated: its paginate() reads the request, even inside a paginated parent. */
export class PlainList extends Component {
  async render() {
    const posts = await Post.orderBy('id').paginate(3)
    return <p class="plain">plain page {posts.currentPage()} at {posts.path()}</p>
  }
}

/** Rendered after the children: the parent's page again, so each child's render left the parent's state alone. */
async function BoardPageAgain() {
  return <p class="after">after the children, board page {(await Post.orderBy('id').paginate(5)).currentPage()}</p>
}

/** A paginated page (five posts a page) with a paginated child and a plain one: each renders with its own page. */
export class Board extends WithPagination(Component) {
  async render() {
    const posts = await Post.orderBy('id').paginate(5)
    return (
      <section>
        <p class="board">board page {posts.currentPage()}: {posts.items().map((post) => post.title).join(', ')}</p>
        <Live component={PostList} o:key="list" />
        <Live component={PlainList} o:key="plain" />
        <BoardPageAgain />
      </section>
    )
  }
}

/** Not paginated, and it paginates in mount(): there the request decides, even inside a paginated parent. */
export class MountedList extends Component {
  seen = ''

  async mount() {
    const posts = await Post.orderBy('id').paginate(3)
    this.seen = `page ${posts.currentPage()} at ${posts.path()}`
  }

  render() {
    return <p class="mounted">mounted on {this.seen}</p>
  }
}

/** A paginated page that starts on page 2, with a child that paginates in mount(): the parent keeps its page. */
export class MountBoard extends WithPagination(Component) {
  mount() {
    this.page = 2
  }

  async render() {
    const posts = await Post.orderBy('id').paginate(5)
    return (
      <section>
        <p class="board">board page {posts.currentPage()}</p>
        <Live component={MountedList} o:key="mounted" />
        <BoardPageAgain />
      </section>
    )
  }
}

/** Its posts are a computed paginator that an action reads before render() does ("select every post on this page"). */
export class SelectablePosts extends WithPagination(Component) {
  selected: number[] = []

  @Computed
  get posts() {
    return Post.orderBy('id').paginate(3)
  }

  async selectPage() {
    this.selected = (await this.posts).items().map((post) => post.id)
  }

  async render() {
    const posts = await this.posts
    return (
      <div>
        <ul>
          {posts.items().map((post) => (
            <li>{post.title}</li>
          ))}
        </ul>
        <p class="selected">selected {this.selected.join(', ')}</p>
        <p class="meta">
          page {posts.currentPage()} of {posts.lastPage()}, next {posts.nextPageUrl() ?? 'none'}
        </p>
      </div>
    )
  }
}

/** Paginated, and it paginates in mount(): there it reads its own page (one given at mount counts). */
export class MountPagedPosts extends WithPagination(Component) {
  seen = ''

  async mount() {
    const posts = await Post.orderBy('id').paginate(3)
    this.seen = `page ${posts.currentPage()} at ${posts.path()}: ${posts.items().map((post) => post.title).join(', ')}`
  }

  render() {
    return <p class="mounted">mounted on {this.seen}</p>
  }
}

/** Three posts a page with the <Pagination> controls (the kits' theme classes; the layout classes are the app's). */
export class PagedPosts extends WithPagination(Component) {
  async render() {
    const posts = await Post.orderBy('id').paginate(3)
    return (
      <div>
        <ul>
          {posts.items().map((post) => (
            <li>{post.title}</li>
          ))}
        </ul>
        <Pagination paginator={posts} class="flex gap-2" />
      </div>
    )
  }
}
