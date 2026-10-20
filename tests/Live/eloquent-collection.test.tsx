import { EloquentCollection } from '@orieljs/database'
import { Component, Live } from '@orieljs/live'
import { beforeEach, describe, expect, test } from 'vitest'
import { createPosts, Post } from './support/admin'
import { LiveTest } from './support/LiveTest'

LiveTest.boot()

/** Keeps a query's models between requests. */
class PostTitles extends Component {
  posts = new EloquentCollection<Post>([])

  async mount() {
    this.posts = await Post.all()
  }

  refresh(): void {}

  render() {
    return (
      <ul>
        {this.posts.all().map((post) => (
          <li>{post.title}</li>
        ))}
      </ul>
    )
  }
}

/** Starts with a query that finds nothing (a search with no match). */
class EmptyResults extends Component {
  posts = new EloquentCollection<Post>([])

  async mount() {
    this.posts = await Post.query().where('title', 'nothing matches').get()
  }

  refresh(): void {}

  render() {
    return <ul>{this.posts.count()}</ul>
  }
}

beforeEach(async () => {
  await createPosts(3)
})

describe('a property holding an Eloquent collection', () => {
  test('is still an Eloquent collection after an update', async () => {
    const titles = await Live.test(PostTitles)
    await titles.call('refresh')
    const posts = titles.get<EloquentCollection<Post>>('posts')
    expect(posts).toBeInstanceOf(EloquentCollection)
    expect(posts.modelKeys()).toEqual([1, 2, 3])
    expect(typeof posts.load).toBe('function')
  })

  test('is still an Eloquent collection after an update when it is empty', async () => {
    const results = await Live.test(EmptyResults)
    await results.call('refresh')
    const posts = results.get<EloquentCollection<Post>>('posts')
    expect(posts).toBeInstanceOf(EloquentCollection)
    expect(posts.modelKeys()).toEqual([])
  })
})
