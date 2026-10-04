import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HttpRequest, Redirector, ResponseFactory, UrlGenerator, ViewFactory, type View } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import {
  abort,
  abortIf,
  abortUnless,
  back,
  contentDisposition,
  HttpException,
  HttpRedirector,
  HttpResponseException,
  HttpResponseFactory,
  IncomingRequest,
  redirect,
  request,
  response,
  route,
  url,
} from '@orieljs/http'
import { BaseRouter, BaseUrlGenerator } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'

const dirs: string[] = []
afterEach(() => {
  Container.setInstance(undefined)
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const factory = new HttpResponseFactory()

describe('HttpResponseFactory', () => {
  test('make() defaults strings to HTML; json() and noContent()', async () => {
    const html = factory.make('<p>x</p>', 201, { 'x-a': '1' })
    expect([html.status, html.headers.get('content-type'), html.headers.get('x-a'), await html.text()]).toEqual([
      201, 'text/html; charset=utf-8', '1', '<p>x</p>',
    ])
    expect(factory.make('plain', 200, { 'content-type': 'text/plain' }).headers.get('content-type')).toBe('text/plain')
    expect(factory.make().status).toBe(200)
    const json = factory.json({ a: 1 }, 422)
    expect([json.status, json.headers.get('content-type'), await json.json()]).toEqual([422, 'application/json', { a: 1 }])
    expect(factory.noContent().status).toBe(204)
  })

  test('download() and file() stream a file with type, length and disposition; a missing file is a 404', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'oriel-download-'))
    dirs.push(dir)
    const path = join(dir, 'report.pdf')
    writeFileSync(path, 'PDF-BYTES')
    const download = await factory.download(path, 'Résumé.pdf')
    expect(download.headers.get('content-type')).toBe('application/pdf')
    expect(download.headers.get('content-length')).toBe('9')
    expect(download.headers.get('content-disposition')).toBe(`attachment; filename="R_sum_.pdf"; filename*=UTF-8''R%C3%A9sum%C3%A9.pdf`)
    expect(await download.text()).toBe('PDF-BYTES')
    const inline = await factory.file(path)
    expect(inline.headers.get('content-disposition')).toBe('inline; filename="report.pdf"')
    const missing = join(dir, 'missing.txt')
    await expect(factory.download(missing)).rejects.toMatchObject({ kind: 'Http', status: 404 })
    const error = await (async () => {
      try {
        await factory.download(missing)
        return undefined
      } catch (e) {
        return e as HttpException
      }
    })()
    expect(error?.message).not.toContain('missing.txt')
  })

  test('stream() wraps a ReadableStream; view() renders through the ViewFactory', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('chunk'))
        controller.close()
      },
    })
    expect(await factory.stream(body, 206).text()).toBe('chunk')
    const root = new Container()
    root.instance(ViewFactory, {
      make: (name: string, data?: Record<string, unknown>) => ({ render: async () => `${name}:${String(data?.title)}` }) as View,
      exists: () => true,
      share: () => undefined,
      composer: () => undefined,
      renderToString: async () => '',
    })
    const view = await root.run(() => factory.view('home', { title: 'Hi' }, 201))
    expect([view.status, await view.text()]).toEqual([201, 'home:Hi'])
  })

  test('contentDisposition quotes and escapes', () => {
    expect(contentDisposition('attachment', 'a "b".txt')).toBe('attachment; filename="a \\"b\\".txt"')
  })
})

describe('helpers', () => {
  function app() {
    const root = new Container()
    const router = new BaseRouter(root)
    router.get('/posts/{post}', () => 'x').name('posts.show')
    root.instance(UrlGenerator, new BaseUrlGenerator(router, root))
    root.instance(ResponseFactory, factory)
    root.instance(Redirector, new HttpRedirector())
    const scope = root.createScope()
    scope.instance(HttpRequest, new IncomingRequest(new Request('http://app.test/now?q=search', { headers: { referer: 'http://app.test/before' } })))
    return scope
  }

  test('request(), response(), url() and route()', () => {
    app().run(() => {
      expect(request().path()).toBe('now')
      expect(request('q')).toBe('search')
      expect(request('missing', 'default')).toBe('default')
      expect(response()).toBe(factory)
      expect(response('hi', 201).status).toBe(201)
      expect(url('/a', { b: 1 })).toBe('http://app.test/a?b=1')
      expect(url().current()).toBe('http://app.test/now')
      expect(route('posts.show', 3)).toBe('http://app.test/posts/3')
    })
  })

  test('redirect() and back()', () => {
    app().run(() => {
      expect(redirect()).toBeInstanceOf(HttpRedirector)
      expect(redirect('/home', 301).targetUrl).toBe('http://app.test/home')
      expect(back().targetUrl).toBe('http://app.test/before')
    })
  })

  test('abort(), abortIf() and abortUnless() throw HttpExceptions (or carry a Response)', () => {
    expect(() => abort(404)).toThrow(HttpException)
    const error = (() => { try { abort(403, 'Nope', { 'x-r': '1' }) } catch (e) { return e as HttpException } })()!
    expect([error.kind, error.status, error.message, error.headers]).toEqual(['Http', 403, 'Nope', { 'x-r': '1' }])
    const carried = new Response('teapot', { status: 418 })
    const wrapped = (() => { try { abort(carried) } catch (e) { return e as HttpResponseException } })()!
    expect([wrapped.response, wrapped.status]).toEqual([carried, 418])
    expect(() => abortIf(false, 500)).not.toThrow()
    expect(() => abortIf(1, 500)).toThrow(HttpException)
    expect(() => abortUnless(true, 500)).not.toThrow()
    expect(() => abortUnless('', 401)).toThrow(HttpException)
  })
})
