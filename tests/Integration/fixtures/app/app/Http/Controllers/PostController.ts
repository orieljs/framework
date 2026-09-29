import { Event, redirect, request } from '@orieljs/framework'
import { PostCreated } from '../../Events/PostCreated'
import { Post } from '../../Models/Post'
import { StorePostRequest } from '../Requests/StorePostRequest'

export class PostController {
  async store() {
    const data = await StorePostRequest.validate<{ title: string; body: string }>()
    const user = request().user<{ id: number }>()!
    const post = await Post.create({ ...data, user_id: user.id })
    await Event.dispatch(new PostCreated(post))
    return redirect().route('posts.show', { post: post.getKey() })
  }

  show(post: Post) {
    return post.toJSON()
  }
}
