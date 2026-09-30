import { Model } from '@orieljs/framework'

export class Post extends Model {
  // What `oriel model:types` generates for the posts table.
  declare $attributes?: { id: number; title: string; published_at: Date | null }
  declare id: number
  declare title: string
}
