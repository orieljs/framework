import { fake, Factory } from '@orieljs/database'
import { Post } from '../../app/Models/Post'
import UserFactory from './UserFactory'

export class PostFactory extends Factory<Post> {
  model = Post

  definition() {
    return {
      title: fake().sentence(3),
      slug: (attributes: Record<string, unknown>) => String(attributes.title).toLowerCase().replace(/[^a-z]+/g, '-'),
      user_id: UserFactory.new(),
    }
  }
}
