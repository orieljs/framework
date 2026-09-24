import { Collection } from './Collection'

type Source<T> = () => AsyncIterable<T> | Iterable<T>

/** Pull-based and async: for DB cursors (Model.lazy()) and large files. */
export class LazyCollection<T> implements AsyncIterable<T> {
  constructor(private readonly source: Source<T>) {}

  static make<T>(source: Source<T>): LazyCollection<T> {
    return new LazyCollection(source)
  }

  async *[Symbol.asyncIterator](): AsyncIterator<T> {
    yield* this.source()
  }

  map<U>(callback: (item: T, index: number) => U | Promise<U>): LazyCollection<U> {
    const self = this
    return new LazyCollection(async function* () {
      let i = 0
      for await (const item of self) yield await callback(item, i++)
    })
  }

  filter(callback: (item: T, index: number) => unknown): LazyCollection<T> {
    const self = this
    return new LazyCollection(async function* () {
      let i = 0
      for await (const item of self) if (await callback(item, i++)) yield item
    })
  }

  take(count: number): LazyCollection<T> {
    const self = this
    return new LazyCollection(async function* () {
      if (count <= 0) return
      let taken = 0
      for await (const item of self) {
        yield item
        if (++taken >= count) return
      }
    })
  }

  chunk(size: number): LazyCollection<Collection<T>> {
    const self = this
    return new LazyCollection(async function* () {
      if (size <= 0) return
      let buffer: T[] = []
      for await (const item of self) {
        buffer.push(item)
        if (buffer.length === size) {
          yield new Collection(buffer)
          buffer = []
        }
      }
      if (buffer.length) yield new Collection(buffer)
    })
  }

  /** Return false from the callback to stop. */
  async each(callback: (item: T, index: number) => unknown): Promise<void> {
    let i = 0
    for await (const item of this) if ((await callback(item, i++)) === false) return
  }

  async first(callback?: (item: T) => unknown): Promise<T | undefined> {
    for await (const item of this) if (!callback || (await callback(item))) return item
    return undefined
  }

  async count(): Promise<number> {
    let n = 0
    for await (const item of this) {
      void item
      n++
    }
    return n
  }

  async collect(): Promise<Collection<T>> {
    const items: T[] = []
    for await (const item of this) items.push(item)
    return new Collection(items)
  }
}
