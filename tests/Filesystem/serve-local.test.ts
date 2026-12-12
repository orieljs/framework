import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application, HttpResponse, IncomingRequest, Storage } from '@orieljs/framework'
import { ServeFile } from '@orieljs/filesystem'
import { ConfigRepository, type Application as AppContract } from '@orieljs/framework/contracts'
import { TestCase } from '@orieljs/framework/testing'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

const inAMinute = () => new Date(Date.now() + 60_000)

/** The framework's application in a temporary folder: `local` is served, `media` is a served public disk, `plain` isn't served. */
function serveTest(env: string) {
  return class extends TestCase {
    static override hooks = { beforeEach, afterEach }
    dir = ''

    override createApplication() {
      this.dir = mkdtempSync(join(tmpdir(), 'oriel-serve-'))
      mkdirSync(join(this.dir, 'private/reports'), { recursive: true })
      mkdirSync(join(this.dir, 'media'), { recursive: true })
      writeFileSync(join(this.dir, 'private/reports/q3 summary.txt'), 'hello')
      writeFileSync(join(this.dir, 'private/secret.txt'), 'secret')
      writeFileSync(join(this.dir, 'media/photo.txt'), 'photo')
      return Application.configure({ basePath: this.dir }).create()
    }

    protected override defineEnvironment(app: AppContract): void {
      const config = app.make(ConfigRepository)
      config.set('app.env', env)
      config.set('app.url', 'http://localhost')
      config.set('app.key', `base64:${Buffer.alloc(32, 7).toString('base64')}`)
      config.set('filesystems.disks', {
        local: { driver: 'local', root: join(this.dir, 'private'), serve: true },
        media: { driver: 'local', root: join(this.dir, 'media'), url: 'http://localhost/media', visibility: 'public', serve: true },
        plain: { driver: 'local', root: join(this.dir, 'private') },
      })
    }

    override async tearDown(): Promise<void> {
      await super.tearDown()
      rmSync(this.dir, { recursive: true, force: true })
    }
  }
}

describe('a served local disk', () => {
  const t = serveTest('local').boot()

  test("a served disk's temporaryUrl() serves the file", async () => {
    const url = await Storage.disk('local').temporaryUrl('reports/q3 summary.txt', inAMinute())
    expect(url).toMatch(/^http:\/\/localhost\/storage\/reports\/q3%20summary\.txt\?expires=\d+&signature=[0-9a-f]{64}$/)
    const response = await t.get(url)
    response.assertOk()
    expect(response.getContent()).toBe('hello')
    response.assertHeader('Content-Type', 'text/plain')
    response.assertHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
    response.assertHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
    response.assertHeader('Content-Disposition', 'inline; filename="q3 summary.txt"')
  })

  test('an expired or altered signature answers 403', async () => {
    const url = await Storage.disk('local').temporaryUrl('reports/q3 summary.txt', inAMinute())
    ;(await t.get(url.replace(/.$/, (last) => (last === '0' ? '1' : '0')))).assertStatus(403)
    ;(await t.get(url.replace('q3%20summary', 'q4%20summary'))).assertStatus(403)
    ;(await t.get('/storage/secret.txt')).assertStatus(403)
    const expired = await Storage.disk('local').temporaryUrl('reports/q3 summary.txt', new Date(Date.now() - 1000))
    ;(await t.get(expired)).assertStatus(403)
  })

  test('a missing file or one outside the root answers 404', async () => {
    ;(await t.get(await Storage.disk('local').temporaryUrl('reports/missing.txt', inAMinute()))).assertStatus(404)
    ;(await t.get(await Storage.disk('local').temporaryUrl('reports', inAMinute()))).assertStatus(404)
    ;(await t.get('/media/..%2Fprivate%2Fsecret.txt')).assertStatus(404)
  })

  test("a local disk's file is answered as the file itself (no stream opened), with its headers", async () => {
    const config = { driver: 'local', root: join(t.dir, 'media'), visibility: 'public', serve: true }
    const response = await new ServeFile('media', config, false).handle(new IncomingRequest(new Request('http://localhost/media/photo.txt')), 'photo.txt')
    expect(response).toBeInstanceOf(HttpResponse)
    expect((response as HttpResponse).content).toEqual({ kind: 'file', path: join(t.dir, 'media/photo.txt'), size: 5 })
    expect(response.headers.get('content-type')).toBe('text/plain')
    expect(response.headers.get('content-length')).toBe('5')
    expect(response.headers.get('content-disposition')).toBe('inline; filename="photo.txt"')
  })

  test('a public disk needs no signature', async () => {
    const response = await t.get('/media/photo.txt')
    response.assertOk()
    expect(response.getContent()).toBe('photo')
    expect(await Storage.disk('media').temporaryUrl('photo.txt', inAMinute())).toMatch(/^http:\/\/localhost\/media\/photo\.txt\?expires=/)
  })

  test('without serve, temporaryUrl() throws, naming serve: true', async () => {
    await expect(Storage.disk('plain').temporaryUrl('secret.txt', inAMinute())).rejects.toThrow(/serve: true/)
  })
})

describe('in production', () => {
  const t = serveTest('production').boot()

  test('a bad signature answers 404', async () => {
    const url = await Storage.disk('local').temporaryUrl('reports/q3 summary.txt', inAMinute())
    ;(await t.get(url)).assertOk()
    ;(await t.get(url.replace(/signature=\w+/, 'signature=0'))).assertStatus(404)
  })
})
