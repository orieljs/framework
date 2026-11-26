import { inject, request, Route } from '@orieljs/framework'
import { Session } from '@orieljs/framework/contracts'
import { PostCollection } from '../app/Http/Resources/PostCollection'
import { PostResource } from '../app/Http/Resources/PostResource'
import { UserResource } from '../app/Http/Resources/UserResource'
import { Post } from '../app/Models/Post'
import { User } from '../app/Models/User'

Route.get('/ping', () => ({ pong: true }))

// The api group has no session: the default (session) guard finds nobody and starts none; the token guard reads the bearer token.
Route.get('/me', async () => {
  const user = await request().user<User>()
  const token = await request().user<User>('token')
  const started = (inject(Session) as Session & { isStarted(): boolean }).isStarted()
  return { user: user?.getAttribute('name') ?? null, token: token?.getAttribute('name') ?? null, started }
})

Route.get('/user', () => request().user()).middleware('auth:token')

// API resources.
Route.get('/resources/posts/{id}', async (id: string) => PostResource.make(await Post.with('user').findOrFail(id)))
Route.get('/resources/posts/{id}/bare', async (id: string) => PostResource.make(await Post.findOrFail(id)))
Route.post('/resources/posts', async () => PostResource.make(await Post.create({ title: 'New', body: 'Body', user_id: (await User.query().firstOrFail()).getKey() })))
Route.put('/resources/posts/{id}', async (id: string) => {
  const post = await Post.findOrFail(id)
  await post.update({ title: 'Changed' })
  return PostResource.make(post)
})
Route.get('/resources/users/{id}', async (id: string) => UserResource.make(await User.query().withCount('posts').findOrFail(id)))
Route.get('/resources/users/{id}/bare', async (id: string) => UserResource.make(await User.findOrFail(id)))
Route.get('/resources/users/{id}/posts', async (id: string) => UserResource.make(await User.with('posts').findOrFail(id)))
Route.get('/resources/posts', async () => new PostCollection(await Post.query().orderBy('id').paginate(1)))
