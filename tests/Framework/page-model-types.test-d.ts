import type {} from '../Database/fixtures/types-app/types/models'
import { Model, type LoadedLeaf, type WithLoaded } from '@orieljs/database'
import type { Serialized } from '@orieljs/inertia'
import { expectTypeOf, test } from 'vitest'
import { Author } from '../Database/fixtures/types-app/app/Models/Author'
import { Book } from '../Database/fixtures/types-app/app/Models/Book'

// The fixtures' types come from the generated types-app/types/models.d.ts: Author's `visible` is id, name and books;
// Book hides author_id and appends label.

type AuthorJson = { id: number; name: string }
type BookJson = { id: number; co_author_id: number | null; title: string; pages: string; label: string }
/** An intersection written as one object, as the page types give it. */
type Flat<T> = { [K in keyof T]: T[K] }

test("a prop from with('author') has author", async () => {
  const _book = await Book.with('author').firstOrFail()
  expectTypeOf<Serialized<typeof _book>>().toEqualTypeOf<Flat<BookJson & { author: AuthorJson | null }>>()
})

test('a hasMany is an array, and nested paths nest', async () => {
  const _author = await Author.with('books.author').firstOrFail()
  expectTypeOf<Serialized<typeof _author>>().toEqualTypeOf<Flat<AuthorJson & { books: Array<Flat<BookJson & { author: AuthorJson | null }>> }>>()
})

test('name:cols gives only those columns, with the appends', async () => {
  const _author = await Author.with('books:id,title').firstOrFail()
  expectTypeOf<Serialized<typeof _author>>().toEqualTypeOf<Flat<AuthorJson & { books: Array<{ id: number; title: string; label: string }> }>>()
})

test("a relation's key is snake_case", async () => {
  const _book = await Book.with('coAuthor').firstOrFail()
  expectTypeOf<Serialized<typeof _book>['co_author']>().toEqualTypeOf<AuthorJson | null>()
})

test("appends add their accessors' types", () => {
  expectTypeOf<Serialized<Book>['label']>().toEqualTypeOf<string>()
})

test("visible narrows, and leaves out a relation it doesn't name", async () => {
  const _author = await Author.with('latestBook').firstOrFail()
  expectTypeOf<Serialized<typeof _author>>().toEqualTypeOf<AuthorJson>()
})

class Secretive extends Model {
  declare $attributes?: { id: number; name: string }
  declare $hidden?: 'secret' | 'friends'
  declare $appends?: 'secret' | 'shown'
  declare secret: string
  declare shown: number

  friends() {
    return this.hasMany(Secretive)
  }
}

test('hidden leaves out an append and a relation too', () => {
  expectTypeOf<Serialized<WithLoaded<Secretive, { friends: LoadedLeaf }>>>().toEqualTypeOf<{ id: number; name: string; shown: number }>()
})

class Untyped extends Model {
  related() {
    return this.hasMany(Untyped)
  }
}

test('without generated types nothing changes', () => {
  expectTypeOf<Serialized<WithLoaded<Untyped, { related: LoadedLeaf }>>>().toEqualTypeOf<Serialized<Untyped>>()
})

test("an accessor over a column gives the accessor's type", () => {
  expectTypeOf<Serialized<Book>['pages']>().toEqualTypeOf<string>()
})

class Report extends Model {
  declare $attributes?: { id: number }

  latestPDF() {
    return this.hasOne(Report)
  }
  userURL() {
    return this.hasOne(Report)
  }
  ownerAPIKey() {
    return this.hasOne(Report)
  }
  address2Line() {
    return this.hasOne(Report)
  }
}

test('a relation named with capitals in a row takes the key Str.snake() gives it in toJSON()', () => {
  type Json = Serialized<WithLoaded<Report, { latestPDF: LoadedLeaf; userURL: LoadedLeaf; ownerAPIKey: LoadedLeaf; address2Line: LoadedLeaf }>>
  expectTypeOf<keyof Json>().toEqualTypeOf<'id' | 'latest_pdf' | 'user_url' | 'owner_api_key' | 'address2_line'>()
})
