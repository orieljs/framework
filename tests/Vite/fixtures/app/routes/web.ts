import { inertia, Route } from '@orieljs/framework'
import { PostController } from '../app/Http/Controllers/PostController'
import { Post } from '../app/Models/Post'

Route.get('/', () => inertia('Welcome', { canLogin: true, laravelVersion: '12', tags: ['a', 'b'], meta: { at: new Date() } })).name('home')
Route.get('/posts', [PostController, 'index']).name('posts.index')
Route.get('/posts/{post}/{tab?}', [PostController, 'show']).name('posts.show')
Route.get('/odd', () => inertia('Odd', { post: new Post() }))
