import { Model, type Builder, type LoadedLeaf, type WithLoaded } from '@orieljs/database'
import { Comment } from './Comment'

export enum ArticleStatus {
  Draft = 'draft',
  Live = 'live',
}

/** No attribute declarations: their types come from ../../types/models.d.ts (oriel model:types). */
export class Article extends Model {
  protected override table = 'types_articles'
  protected override fillable = ['title', 'body', 'status']
  protected override hidden = ['meta']
  protected override casts = { status: ArticleStatus, published_at: 'datetime', meta: 'json', is_featured: 'boolean' } as const

  getExcerptAttribute(): string {
    return String(this.getAttribute('body') ?? '').slice(0, 20)
  }

  /** A set mutator: `headline` is written to `title`. */
  setHeadlineAttribute(value: string): void {
    this.setAttribute('title', value)
  }

  comments() {
    return this.hasMany(Comment)
  }

  /** Its own writes and loads go through `this`, and are checked as a caller's are. */
  async publish() {
    return this.update({ status: ArticleStatus.Live, published_at: new Date() })
  }

  bump() {
    return this.fill({ votes: 1 }).forceFill({ is_featured: true })
  }

  async withComments(): Promise<WithLoaded<Article, { comments: LoadedLeaf }>> {
    await this.loadMissing('comments')
    await this.loadCount('comments')
    return this.load('comments')
  }

  checksItsOwnWrites(): void {
    // @ts-expect-error not a column
    this.fill({ titel: 'x' })
    // @ts-expect-error not a relation
    void this.load('coments')
  }

  static scopePublished(query: Builder<Article>) {
    return query.whereNotNull('published_at')
  }

  static scopeOfStatus(query: Builder<Article>, status: ArticleStatus) {
    return query.where('status', status)
  }
}
