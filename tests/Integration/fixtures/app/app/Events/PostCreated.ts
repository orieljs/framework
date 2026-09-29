import type { Post } from '../Models/Post'

export class PostCreated {
  constructor(public readonly post: Post) {}
}
