import { PaginationState, type PaginationState as PaginationStateContract, type Token } from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

test('PaginationState overrides the page and the path the paginators read from the request', () => {
  expectTypeOf(PaginationState).toEqualTypeOf<Token<PaginationStateContract>>()
  expectTypeOf<PaginationStateContract['currentPage']>().toEqualTypeOf<(pageName: string) => number | undefined>()
  expectTypeOf<PaginationStateContract['currentPath']>().toEqualTypeOf<() => string | undefined>()
})
