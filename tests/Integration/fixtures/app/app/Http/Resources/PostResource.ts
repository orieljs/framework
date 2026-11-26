import { JsonResource } from '@orieljs/framework'
import type { HttpRequest } from '@orieljs/framework/contracts'
import type { Post } from '../../Models/Post'
import { UserResource } from './UserResource'

export class PostResource extends JsonResource<Post> {
  override toArray(_request: HttpRequest) {
    return {
      id: this.resource.getKey(),
      title: this.resource.getAttribute<string>('title'),
      user: UserResource.make(this.whenLoaded('user')),
      author_name: this.whenLoaded('user', (user) => user.getAttribute<string>('name')),
    }
  }
}
