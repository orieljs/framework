import { Model, type CastDefinition } from '@orieljs/framework'

export class Podcast extends Model {
  protected override fillable: string[] = ['title', 'audio_path']
  protected override casts: Readonly<Record<string, CastDefinition>> = { published_at: 'datetime' }
}
