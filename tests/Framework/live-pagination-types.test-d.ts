import type { Paginated, PaginationProps, PaginationSource } from '@orieljs/framework'
import type { Paginated as LivePaginated, PaginationProps as LivePaginationProps, PaginationSource as LivePaginationSource } from '@orieljs/live'
import { expectTypeOf, test } from 'vitest'

test("the pagination types are Live's", () => {
  expectTypeOf<Paginated>().toEqualTypeOf<LivePaginated>()
  expectTypeOf<PaginationProps>().toEqualTypeOf<LivePaginationProps>()
  expectTypeOf<PaginationSource>().toEqualTypeOf<LivePaginationSource>()
})
