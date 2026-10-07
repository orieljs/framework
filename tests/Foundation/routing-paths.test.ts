import { join } from 'node:path'
import { RoutingPaths } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Application } from '@orieljs/foundation'
import { afterEach, expect, test } from 'vitest'

const basePath = join(import.meta.dirname, '../fixtures/app')
afterEach(() => Container.setInstance(undefined))

test('withRouting() takes several files per group and makes each one absolute, in order', async () => {
  const app = await Application.configure({ basePath })
    .withRouting({ web: ['routes/web.ts', '/abs/routes/auth.ts'], api: ['routes/api.ts'], health: '/up' })
    .create()
  expect(app.make(RoutingPaths)).toEqual({
    web: [join(basePath, 'routes/web.ts'), '/abs/routes/auth.ts'],
    api: [join(basePath, 'routes/api.ts')],
    health: '/up',
    apiPrefix: 'api',
  })
})
