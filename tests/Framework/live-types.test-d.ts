import type { Component, ComponentResult, LiveProps, PersistentMiddleware, ViewComponent } from '@orieljs/framework'
import type { Component as LiveComponent, ComponentResult as LiveComponentResult, LiveProps as LivePackageProps, PersistentMiddleware as LivePersistentMiddleware } from '@orieljs/live'
import type { Component as ViewFunctionComponent } from '@orieljs/view'
import { expectTypeOf, test } from 'vitest'

test('Component is the Live class, ViewComponent the View function-component type', () => {
  expectTypeOf<Component>().toEqualTypeOf<LiveComponent>()
  expectTypeOf<ViewComponent>().toEqualTypeOf<ViewFunctionComponent>()
  expectTypeOf<LiveProps>().toEqualTypeOf<LivePackageProps>()
  expectTypeOf<ComponentResult>().toEqualTypeOf<LiveComponentResult>()
  expectTypeOf<PersistentMiddleware>().toEqualTypeOf<LivePersistentMiddleware>()
})
