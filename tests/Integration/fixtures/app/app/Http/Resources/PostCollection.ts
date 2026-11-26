import { ResourceCollection } from '@orieljs/framework'
import { PostResource } from './PostResource'

/** A collection of posts, each a PostResource. */
export class PostCollection extends ResourceCollection<PostResource> {
  override collects = PostResource
}
