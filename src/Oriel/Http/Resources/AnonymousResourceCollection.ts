import { anonymousCollection, type JsonResource } from './JsonResource'
import { ResourceCollection } from './ResourceCollection'
import type { ResourceClass } from './types'

/** What `PostResource.collection(posts)` makes: a collection whose items are each a PostResource. */
export class AnonymousResourceCollection<R extends object = JsonResource, S = unknown> extends ResourceCollection<R, S> {
  constructor(resource: S, collects: ResourceClass) {
    super(resource)
    this.collects = collects
  }
}
anonymousCollection.Class = AnonymousResourceCollection as unknown as typeof anonymousCollection.Class
