import { Auth, DB, Model, request, Route } from '@orieljs/framework'
import { Component } from '@orieljs/live'

/** A post the admin pages work on (table live_posts, created by createPosts()). */
export class Post extends Model {
  declare id: number
  declare title: string
  declare user_id: number

  protected override table = 'live_posts'
  protected override fillable = ['title', 'user_id']
}

export async function createPosts(count = 0, userId = 1): Promise<Post[]> {
  await DB.statement('create table live_posts (id integer primary key autoincrement, title varchar not null, user_id integer not null, created_at datetime, updated_at datetime)')
  const posts: Post[] = []
  for (let index = 1; index <= count; index++) posts.push(await Post.create({ title: `Post ${index}`, user_id: userId }))
  return posts
}

/** What an admin component saw: its hooks, its actions, and the route each ran under. */
export const seen: { hooks: string[]; actions: string[]; routes: Array<{ name: string | undefined; parameters: unknown }> } = { hooks: [], actions: [], routes: [] }

export function resetSeen(): void {
  seen.hooks = []
  seen.actions = []
  seen.routes = []
}

/** An admin page (Route.get('/admin/...', Dashboard) behind auth and can:admin). */
export class Dashboard extends Component {
  boot() {
    seen.hooks.push('boot')
  }

  hydrate() {
    seen.hooks.push('hydrate')
  }

  async publish() {
    seen.actions.push(`publish:${(await request().user<{ name: string }>())?.name ?? 'guest'}`)
    seen.routes.push({ name: Route.currentRouteName(), parameters: request().route() })
  }

  async logout() {
    await Auth.logout()
  }

  render() {
    return <div>dashboard</div>
  }
}

/** /posts/{post}/edit, behind can:update-post,post. */
export class EditPost extends Component {
  hydrate() {
    seen.hooks.push('hydrate')
  }

  rename() {
    seen.actions.push('rename')
    seen.routes.push({ name: Route.currentRouteName(), parameters: request().route() })
  }

  render() {
    return <div>edit</div>
  }
}
