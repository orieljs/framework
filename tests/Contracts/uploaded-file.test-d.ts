import type { UploadedFile } from '@orieljs/contracts'
import type { FormUploadedFile } from '@orieljs/http'
import type { TemporaryUploadedFile } from '@orieljs/live'
import { expectTypeOf, test } from 'vitest'

test('an uploaded file has hashName(), clientExtension(), text() and stream()', () => {
  expectTypeOf<UploadedFile['hashName']>().toEqualTypeOf<() => string>()
  expectTypeOf<UploadedFile['clientExtension']>().toEqualTypeOf<() => string>()
  expectTypeOf<UploadedFile['text']>().toEqualTypeOf<() => Promise<string>>()
  expectTypeOf<UploadedFile['stream']>().toEqualTypeOf<() => ReadableStream<Uint8Array>>()
})

test("a form upload and Live's temporary upload are uploaded files", () => {
  expectTypeOf<FormUploadedFile>().toExtend<UploadedFile>()
  expectTypeOf<TemporaryUploadedFile>().toExtend<UploadedFile>()
})
