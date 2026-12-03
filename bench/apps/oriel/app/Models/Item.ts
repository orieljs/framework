import { Model } from '@orieljs/framework'

/** The benchmark's table, seeded by bench/seed.mjs (no migration of its own). */
export class Item extends Model {
  protected override table = 'items'
  override timestamps = false

  declare id: number
  declare name: string
  declare price: number
}
