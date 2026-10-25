import { inertia } from '@orieljs/framework'

export class PostController {
  index() {
    return inertia('Posts/Index')
  }

  show() {
    return inertia('Posts/Show')
  }
}
