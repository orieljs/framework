import { Inertia, inertia, redirect } from '@orieljs/framework'
import { Post } from '../../Models/Post'

export class PostController {
  async index() {
    return inertia('Posts/Index', {
      posts: await Post.paginate(15),
      filters: { search: '' },
      stats: Inertia.defer(async () => ({ views: 10 })),
      tab: Inertia.optional(() => 'recent'),
    })
  }

  async show(post: Post) {
    if (post.title === '') return redirect('/posts')
    return inertia('Posts/Show', { post, publishedAt: new Date(), canEdit: true })
  }

  static create() {
    return inertia('Posts/Create')
  }
}
