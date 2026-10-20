import { browserWindow, visit } from '../InertiaClient/conformance/browser'
import { rmSync } from 'node:fs'
import { Live } from '@orieljs/live-client'
import { FakeFile } from '@orieljs/framework/testing'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { UPLOAD_ROOT } from './app/config/filesystems'
import { startLiveServer, type LiveServer } from './server'

let server: LiveServer
beforeAll(async () => void (server = await startLiveServer()))
afterAll(async () => {
  await server.close()
  rmSync(UPLOAD_ROOT, { recursive: true, force: true })
})
beforeEach(() => server?.clear())
afterEach(() => {
  Live.stop()
  vi.restoreAllMocks()
  Object.assign(browserWindow, { XMLHttpRequest: RealXMLHttpRequest })
})

const RealXMLHttpRequest = browserWindow.XMLHttpRequest

/** An upload request the test answers itself: its files stay on their way until answer() or abort(). */
class HeldUpload {
  static sent: (request: HeldUpload) => void = () => undefined
  status = 0
  responseText = ''
  readonly upload = { addEventListener: () => undefined }
  readonly #listeners = new Map<string, () => void>()
  open(): void {}
  setRequestHeader(): void {}
  addEventListener(type: string, listener: () => void): void {
    this.#listeners.set(type, listener)
  }
  send(): void {
    HeldUpload.sent(this)
  }
  abort(): void {
    this.#listeners.get('abort')?.()
  }
  fail(): void {
    this.#listeners.get('error')?.()
  }
  answer(status: number, body = ''): void {
    this.status = status
    this.responseText = body
    this.#listeners.get('load')?.()
  }
}

/** Holds the next upload request: resolves with it once its files are sent. */
function holdUpload(): Promise<HeldUpload> {
  Object.assign(browserWindow, { XMLHttpRequest: HeldUpload })
  return new Promise((resolve) => (HeldUpload.sent = resolve))
}

/** Holds the next Live request until the returned function lets it go. */
function holdRequest(): () => void {
  const fetch = browserWindow.fetch.bind(browserWindow)
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  vi.spyOn(browserWindow, 'fetch').mockImplementationOnce(async (...args: Parameters<typeof fetch>) => {
    await held
    return fetch(...args)
  })
  return release
}

const shown = (selector: string) => ($(selector) as unknown as HTMLElement).style.display !== 'none'

const $ = (selector: string) => document.querySelector(selector) as HTMLInputElement

/** A file in the page's own (happy-dom) File type, with the bytes of a test fake. */
async function file(fake: File): Promise<File> {
  return new browserWindow.File([await fake.arrayBuffer()], fake.name, { type: fake.type }) as unknown as File
}

/** What a user picking files in the input does: its files change, then a change event. */
function pick(input: HTMLInputElement, ...files: File[]): void {
  Object.defineProperty(input, 'files', { configurable: true, get: () => files })
  input.dispatchEvent(new window.Event('change', { bubbles: true }))
}

/** The upload events the input sent, in order. */
function recordEvents(input: HTMLInputElement): string[] {
  const seen: string[] = []
  for (const type of ['live-upload-start', 'live-upload-progress', 'live-upload-finish', 'live-upload-error', 'live-upload-cancel']) {
    input.addEventListener(type, (event) => seen.push(`${type}:${(event as CustomEvent<{ property: string }>).detail.property}`))
  }
  return seen
}

const calls = () => server.updates.flatMap((update) => update.components.flatMap((component) => component.calls.map((call) => call.method)))

async function open(): Promise<void> {
  await visit(`${server.url}/uploads`)
  Live.start()
}

describe('o:model on a file input', () => {
  test('uploads the picked file to the temporary disk; the property gets it and the preview shows', async () => {
    await open()
    const events = recordEvents($('#photo'))
    pick($('#photo'), await file(FakeFile.image('me.png')))
    await Live.settled()
    expect(calls()).toEqual(['_startUpload', '_finishUpload'])
    expect(events.filter((event) => !event.startsWith('live-upload-progress'))).toEqual(['live-upload-start:photo', 'live-upload-finish:photo'])
    const preview = $('#preview') as unknown as HTMLImageElement
    expect(preview.getAttribute('src')).toMatch(/^\/oriel\/live\/preview-file\/[A-Za-z0-9]{40}\.png\?expires=\d+&signature=[0-9a-f]+$/)
    const image = await browserWindow.fetch(server.url + preview.getAttribute('src'))
    expect(image.status).toBe(200)
    expect(image.headers.get('content-type')).toBe('image/png')
    expect(($('#photo-loading') as HTMLElement).style.display).toBe('none')
  })

  test('with multiple, every picked file goes up in one upload and the property becomes an array', async () => {
    await open()
    pick($('#gallery'), await file(FakeFile.image('a.png')), await file(FakeFile.image('b.png')))
    await Live.settled()
    expect($('#gallery-names').textContent).toBe('a.png,b.png')
    expect(server.updates.at(-1)!.components[0]!.calls[0]!.params[2]).toBe(true)
  })

  test('a file the upload rules refuse comes back as an error on the property, and the input tells it', async () => {
    await open()
    const events = recordEvents($('#photo'))
    pick($('#photo'), await file(FakeFile.create('big.png', 101, 'image/png')))
    await Live.settled()
    expect(calls()).toEqual(['_startUpload', '_uploadErrored'])
    expect($('#error').textContent).toBe('The photo field must not be greater than 100 kilobytes.')
    expect(events.filter((event) => !event.startsWith('live-upload-progress'))).toEqual(['live-upload-start:photo', 'live-upload-error:photo'])
    expect(document.querySelector('#preview')).toBeNull()
  })

  test("an upload the route refuses without errors (a 413), or that never arrives, fails with Livewire's message", async () => {
    for (const fail of [(request: HeldUpload) => request.answer(413), (request: HeldUpload) => request.fail()]) {
      server.clear()
      await open()
      const events = recordEvents($('#photo'))
      const uploading = holdUpload()
      pick($('#photo'), await file(FakeFile.image('me.png')))
      fail(await uploading)
      await Live.settled()
      expect(server.updates.at(-1)!.components[0]!.calls).toEqual([{ method: '_uploadErrored', params: ['photo', null, false] }])
      expect($('#error').textContent).toBe('The photo failed to upload.')
      expect(events.filter((event) => !event.startsWith('live-upload-progress'))).toEqual(['live-upload-start:photo', 'live-upload-error:photo'])
      Live.stop()
    }
  })

  test('saving stores the upload; the reset property empties the input', async () => {
    await open()
    pick($('#photo'), await file(FakeFile.image('me.png')))
    await Live.settled()
    $('#save').click()
    await Live.settled()
    expect($('#saved').textContent).toMatch(/^photos\/[A-Za-z0-9]{40}\.png$/)
    expect(document.querySelector('#preview')).toBeNull()
    expect($('#photo').value).toBe('')
  })

  test('a click on the input empties it first, so picking the same file again uploads it again', async () => {
    await open()
    const input = $('#photo')
    input.value = ''
    const clear = vi.spyOn(input, 'value', 'set')
    input.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    expect(clear).toHaveBeenCalledWith('')
  })
})

describe('the upload API of a component', () => {
  test('upload() calls back with the stored name, removeUpload() takes it out again', async () => {
    await open()
    const component = Live.first()!
    const finish = vi.fn()
    const error = vi.fn()
    component.upload('photo', await file(FakeFile.image('me.png')), finish, error)
    await Live.settled()
    expect(error).not.toHaveBeenCalled()
    expect(finish).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^[A-Za-z0-9]{40}\.png$/))
    expect((component.get('photo') as { filename: string }).filename).toBe(finish.mock.calls[0]![0])
    const removed = vi.fn()
    component.removeUpload('photo', finish.mock.calls[0]![0] as string, removed)
    await Live.settled()
    expect(removed).toHaveBeenCalledOnce()
    expect(component.get('photo')).toBeNull()
    expect(document.querySelector('#preview')).toBeNull()
  })

  test('uploadMultiple() calls back with every stored name; uploads of one property run one after another', async () => {
    await open()
    const component = Live.first()!
    const first = vi.fn()
    const second = vi.fn()
    component.uploadMultiple('gallery', [await file(FakeFile.image('a.png')), await file(FakeFile.image('b.png'))], first)
    component.upload('gallery', await file(FakeFile.image('c.png')), second)
    await Live.settled()
    expect(first.mock.calls[0]![0]).toHaveLength(2)
    expect(second).toHaveBeenCalledOnce()
    expect($('#gallery-names').textContent).toBe('a.png,b.png,c.png')
    expect(calls()).toEqual(['_startUpload', '_finishUpload', '_startUpload', '_finishUpload'])
  })

  test('cancelUpload() stops an upload before its files are sent: nothing is set', async () => {
    await open()
    const component = Live.first()!
    const finish = vi.fn()
    const cancelled = vi.fn()
    component.upload('photo', await file(FakeFile.image('me.png')), finish, undefined, undefined, cancelled)
    component.cancelUpload('photo')
    await Live.settled()
    expect(cancelled).toHaveBeenCalledOnce()
    expect(finish).not.toHaveBeenCalled()
    expect(calls()).toEqual(['_startUpload'])
    expect(component.get('photo')).toBeNull()
  })
})

describe('o:loading during an upload', () => {
  test('o:target on the property shows it while the files are on their way, and keeps it on when another request ends', async () => {
    await open()
    const uploading = holdUpload()
    pick($('#photo'), await file(FakeFile.image('me.png')))
    const request = await uploading
    expect(shown('#photo-loading')).toBe(true)
    await Live.first()!.call('ping')
    expect(shown('#photo-loading')).toBe(true)
    request.answer(413)
    await Live.settled()
    expect(shown('#photo-loading')).toBe(false)
  })

  test("an upload that ends leaves on the indicators of a request still in flight", async () => {
    await open()
    const component = Live.first()!
    const uploading = holdUpload()
    pick($('#photo'), await file(FakeFile.image('me.png')))
    await uploading
    const release = holdRequest()
    const pinged = component.call('ping')
    await vi.waitFor(() => expect(component.inFlight).toBe(true))
    expect([shown('#pinging'), shown('#busy')]).toEqual([true, true])
    component.cancelUpload('photo')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect([shown('#photo-loading'), shown('#pinging'), shown('#busy')]).toEqual([false, true, true])
    release()
    await pinged
    await Live.settled()
    expect([shown('#photo-loading'), shown('#pinging'), shown('#busy')]).toEqual([false, false, false])
  })
})
