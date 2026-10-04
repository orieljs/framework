import type { Application } from '@orieljs/framework/contracts'
import { test } from 'vitest'
import { LiveTest, postUpdate, snapshotOf } from './support/LiveTest'

class CsrfTest extends LiveTest {
  protected override defineEnvironment(app: Application): void {
    // Not unit tests run from the console: VerifyCsrfToken checks the token (the client tests cover a valid one).
    app.setRunningInConsole(false)
  }
}

const t = CsrfTest.boot()

test('an update without a CSRF token is a 419', async () => {
  const snapshot = snapshotOf((await t.get('/counter')).content)
  ;(await postUpdate(t, { snapshot, calls: [{ method: 'increment' }] })).assertStatus(419)
})
