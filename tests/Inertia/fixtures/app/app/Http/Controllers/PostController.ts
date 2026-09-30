import { inertia, Inertia } from '@orieljs/inertia'

export class PostController {
  index() {
    return inertia('Posts/Index', {
      posts: [{ id: 1, title: 'Hello' }],
      stats: Inertia.defer(() => ({ views: 10 })),
      filters: Inertia.optional(() => ({ q: '' })),
    })
  }
}
