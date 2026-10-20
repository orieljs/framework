import { Factory, fake } from '@orieljs/framework'
import { Post } from '../../app/Models/Post'
import UserFactory from './UserFactory'

export default class PostFactory extends Factory<Post> {
  model = Post

  definition() {
    const title = fake().sentence()

    return {
      title,
      slug: fake().slug(),
      body: fake().paragraph(),
      author_id: UserFactory.new(),
    }
  }

  /** Indicate that the post is published. */
  published() {
    return this.state({ published_at: new Date() })
  }
}
