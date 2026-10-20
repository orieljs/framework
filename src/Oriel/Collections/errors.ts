/** Thrown by sole() and firstOrFail() when no item matches (Laravel's ItemNotFoundException). */
export class ItemNotFoundError extends Error {
  override readonly name = 'ItemNotFoundError'

  constructor() {
    super('Item not found.')
  }
}

/** Thrown by sole() when more than one item matches (Laravel's MultipleItemsFoundException). */
export class MultipleItemsFoundError extends Error {
  override readonly name = 'MultipleItemsFoundError'

  constructor(readonly count: number) {
    super(`${count} items were found.`)
  }
}
