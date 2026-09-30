import { InertiaFactory, type InertiaResponse } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { BaseRouter, RoutingError } from '@orieljs/routing'
import { expect, test } from 'vitest'

test('Route.inertia() registers GET/HEAD and renders through the InertiaFactory with the route parameters', async () => {
  const container = new Container()
  const rendered: unknown[] = []
  container.instance(InertiaFactory, {
    render: (component: string, props: Record<string, unknown>) => {
      rendered.push([component, props])
      return {} as InertiaResponse
    },
  } as unknown as InertiaFactory)
  const router = new BaseRouter(container)
  const route = router.inertia('/teams/{team}', 'Teams/Show', { tab: 'members' })
  expect(route.methods).toEqual(['GET', 'HEAD'])
  const action = (route as unknown as { action: (...values: unknown[]) => unknown }).action
  await container.run(() => action('acme'))
  expect(rendered).toEqual([['Teams/Show', { tab: 'members', team: 'acme' }]])
})

test('Route.inertia() fails clearly without Inertia', async () => {
  const router = new BaseRouter(new Container())
  const route = router.inertia('/about', 'About')
  const action = (route as unknown as { action: (...values: unknown[]) => unknown }).action
  expect(() => action()).toThrow(RoutingError)
})
