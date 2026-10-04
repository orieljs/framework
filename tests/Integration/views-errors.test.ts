import { type ErrorHandler, Storage } from '@orieljs/framework'
import { ConfigRepository, ExceptionHandler, type Application as AppContract } from '@orieljs/framework/contracts'
import { FakeFile } from '@orieljs/framework/testing'
import { describe, expect, test } from 'vitest'
import { IntegrationTest } from './support/IntegrationTest'

/** Logs to the null channel: the reporter's log write isn't awaited and can outlive teardown, which removes the temp root. */
class QuietTest extends IntegrationTest {
  protected override async defineEnvironment(app: AppContract): Promise<void> {
    await super.defineEnvironment(app)
    app.make(ConfigRepository).set('logging.default', 'null')
  }
}

/** The same with app.debug on. */
class DebugTest extends QuietTest {
  protected override async defineEnvironment(app: AppContract): Promise<void> {
    await super.defineEnvironment(app)
    app.make(ConfigRepository).set('app.debug', true)
  }
}

describe('views and error pages', () => {
  const t = QuietTest.boot()

  test('a 404 renders resources/views/errors/404.tsx', async () => {
    ;(await t.get('/nope')).assertNotFound().assertSee('Page not found')
  })

  test('a Server error hides its message unless debug is on', async () => {
    const reported: unknown[] = []
    ;(t.app.make(ExceptionHandler) as ErrorHandler).reportUsing((error: unknown) => void reported.push(error))
    ;(await t.withExceptionHandling().get('/boom')).assertServerError().assertDontSee('secret detail').assertSee('Server Error')
    expect(reported).toHaveLength(1)
  })

  test('an Http abort shows its message at any status and is not reported', async () => {
    const reported: unknown[] = []
    ;(t.app.make(ExceptionHandler) as ErrorHandler).reportUsing((error: unknown) => void reported.push(error))
    ;(await t.getJson('/abort')).assertServiceUnavailable().assertJson({ message: 'Down for maintenance' })
    expect(reported).toEqual([])
  })

  test('assertViewIs names the response view even when a mail view also rendered', async () => {
    ;(await t.get('/mail-then-view')).assertViewIs('home')
  })

  test('a JSON route that rendered a mail view still reports the mail view as the response view', async () => {
    // Pins the current fallback: TestResponse.original falls back to the last view made, so the mail view
    // still counts as the response view here. Change this assertion if that fallback is ever removed.
    ;(await t.get('/mail-then-json')).assertViewIs('mail.welcome')
  })

  test('file upload storage through the real request', async () => {
    const response = await t.post('/upload', { avatar: FakeFile.image('a.png') })
    response.assertOk()
    const { path } = response.json<{ path: string }>()
    expect(path).toMatch(/^avatars\//)
    expect(await Storage.disk('local').exists(path)).toBe(true)
  })
})

describe('with app.debug on', () => {
  const t = DebugTest.boot()

  test('the message is shown', async () => {
    ;(await t.withExceptionHandling().get('/boom')).assertServerError().assertSee('secret detail')
  })
})
