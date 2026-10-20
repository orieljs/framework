import { inertia, redirect } from '@orieljs/framework'
import { Post } from '../../Models/Post'
import { Controller } from './Controller'

export class PostController extends Controller {
  async index() {
    return inertia('Posts/Index', { posts: await Post.latest().get() })
  }

  show(post: Post) {
    return inertia('Posts/Show', { post })
  }

  async store() {
    const post = await Post.create({ title: 'Hello', slug: 'hello', body: '' })
    return redirect().route('posts.show', post)
  }
}
