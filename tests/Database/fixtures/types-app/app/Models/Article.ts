import { Model, type Builder } from '@orieljs/database'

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

  static scopePublished(query: Builder<Article>) {
    return query.whereNotNull('published_at')
  }

  static scopeOfStatus(query: Builder<Article>, status: ArticleStatus) {
    return query.where('status', status)
  }
}
