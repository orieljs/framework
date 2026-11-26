import * as framework from '@orieljs/framework'
import * as live from '@orieljs/live'
import { expect, test } from 'vitest'

test("Live's pagination is on @orieljs/framework, the same objects as @orieljs/live's", () => {
  expect(framework.WithPagination).toBe(live.WithPagination)
  expect(framework.Pagination).toBe(live.Pagination)
  expect(framework.PERSISTENT_MIDDLEWARE).toEqual(['auth', 'verified', 'guest', 'can', 'password.confirm'])
})
