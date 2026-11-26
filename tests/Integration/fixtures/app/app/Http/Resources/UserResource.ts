import { JsonResource } from '@orieljs/framework'
import type { HttpRequest } from '@orieljs/framework/contracts'
import type { User } from '../../Models/User'
import { PostResource } from './PostResource'

export class UserResource extends JsonResource<User> {
  override toArray(_request: HttpRequest) {
    return {
      id: this.resource.getKey(),
      name: this.resource.getAttribute<string>('name'),
      posts_count: this.whenCounted('posts'),
      posts: PostResource.collection(this.whenLoaded('posts')),
    }
  }
}
