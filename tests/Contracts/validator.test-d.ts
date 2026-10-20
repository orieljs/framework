import type { MessageBag, RedirectResponse, ValidationFactory, Validator } from '@orieljs/contracts'
import type { ErrorBag } from '@orieljs/live'
import type { SessionMessageBag } from '@orieljs/session'
import type { MessageBagImpl, ValidationFactoryImpl, ValidatorImpl } from '@orieljs/validation'
import { expectTypeOf, test } from 'vitest'

test("the Validator contract has fail() and the MessageBag contract has add(), for an after() hook", () => {
  expectTypeOf<Validator['fail']>().toEqualTypeOf<(field: string, message: string) => void>()
  expectTypeOf<MessageBag['add']>().toEqualTypeOf<(key: string, message: string) => void>()
  expectTypeOf<ValidatorImpl>().toExtend<Validator>()
  expectTypeOf<MessageBagImpl>().toExtend<MessageBag>()
  expectTypeOf<ErrorBag>().toExtend<MessageBag>()
  expectTypeOf<SessionMessageBag>().toExtend<MessageBag>()
  expectTypeOf<ValidationFactoryImpl>().toExtend<ValidationFactory>()
})

test('withErrors() takes a MessageBag', () => {
  expectTypeOf<MessageBag>().toExtend<Parameters<RedirectResponse['withErrors']>[0]>()
})

test("a manual validator's validated() is typed from its rules", async () => {
  const factory = {} as ValidationFactory
  const validator = factory.make({}, { title: 'required|string', views: 'integer:strict' })
  expectTypeOf(await validator.validated()).toEqualTypeOf<{ title: string; views?: number }>()
  const impl = ({} as ValidationFactoryImpl).make({}, { title: 'required|string' })
  expectTypeOf(await impl.validated()).toEqualTypeOf<{ title: string }>()
})
