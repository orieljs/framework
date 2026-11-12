import type { HasFactory, InertiaPage, JsonWhenCallback, VerifiableUser, VerifyEmailMail } from '@orieljs/framework'
import type { InertiaPage as ContractPage } from '@orieljs/framework/contracts'
import type { HasFactory as DatabaseHasFactory } from '@orieljs/database'
import type { JsonWhenCallback as HttpJsonWhenCallback } from '@orieljs/http'
import type { VerifiableUser as AuthVerifiableUser, VerifyEmailMail as AuthVerifyEmailMail } from '@orieljs/auth'
import { expectTypeOf, test } from 'vitest'

test('InertiaPage is a type export of the main entry too (the root view types its page prop)', () => {
  expectTypeOf<InertiaPage>().toEqualTypeOf<ContractPage>()
})

test('the new type exports are the components\' own', () => {
  expectTypeOf<HasFactory<number>>().toEqualTypeOf<DatabaseHasFactory<number>>()
  expectTypeOf<JsonWhenCallback>().toEqualTypeOf<HttpJsonWhenCallback>()
  expectTypeOf<VerifiableUser>().toEqualTypeOf<AuthVerifiableUser>()
  expectTypeOf<VerifyEmailMail>().toEqualTypeOf<AuthVerifyEmailMail>()
})

test("the Blob disk's types come from @orieljs/framework", () => {
  expectTypeOf<import('@orieljs/framework').BlobClientLike>().toHaveProperty('put')
  expectTypeOf<import('@orieljs/framework').VercelBlobDiskConfig>().toHaveProperty('token')
})
