import { Model } from '@orieljs/framework'
import { User } from './User'

let created = 0

/** How many Post models were created in this process by listeners registered from booted(); it is never reset. */
export function postCreatedCount(): number {
  return created
}

export class Post extends Model {
  protected override fillable: string[] = ['title', 'body', 'user_id']

  static override booted(): void {
    this.created(() => {
      created++
    })
  }

  user() {
    return this.belongsTo(User)
  }
}
