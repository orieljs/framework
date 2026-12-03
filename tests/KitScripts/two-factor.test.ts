import { Window } from 'happy-dom'
import { defineRoutes, router } from '@orieljs/inertia-client'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'
import { fetchRecoveryCodes, fetchSetup, whilePageShown } from '../../src/Oriel/CreateApp/templates/inertia/resources/js/lib/two-factor'

// The Inertia kits' two-factor page asks these JSON routes for what it never holds in its props. The module reads the
// browser's globals when its functions run.
const browser = new Window({ url: 'http://192.168.1.20:8000/settings/two-factor' })
Object.assign(globalThis, { window: browser })

const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><path d="M0 0h7v7H0z"/></svg>'
const CODES = ['abcde-12345', 'fghij-67890', 'klmno-13579', 'pqrst-24680', 'uvwxy-11223', 'zabcd-44556', 'efghi-77889', 'jklmn-99001']
const ASKED = { headers: { Accept: 'application/json' }, credentials: 'same-origin' }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

beforeAll(() => {
  defineRoutes({
    'two-factor.show': { uri: 'settings/two-factor', methods: ['GET', 'HEAD'] },
    'two-factor.qr-code': { uri: 'settings/two-factor/qr-code', methods: ['GET', 'HEAD'] },
    'two-factor.secret-key': { uri: 'settings/two-factor/secret-key', methods: ['GET', 'HEAD'] },
    'two-factor.recovery-codes': { uri: 'settings/two-factor/recovery-codes', methods: ['GET', 'HEAD'] },
  })
})
afterEach(() => vi.restoreAllMocks())
afterAll(async () => {
  await browser.happyDOM.close()
  Reflect.deleteProperty(globalThis, 'window')
})

test("fetchSetup asks the two JSON routes on the page's own origin, and gives the QR code as an image URL", async () => {
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(json(200, { svg: SVG, url: `otpauth://totp/Oriel:ada%40example.com?secret=${SECRET}&issuer=Oriel&algorithm=SHA1&digits=6&period=30` }))
    .mockResolvedValueOnce(json(200, { secretKey: SECRET }))
  expect(await fetchSetup()).toEqual({ qrCode: `data:image/svg+xml;base64,${btoa(SVG)}`, secretKey: SECRET })
  expect(fetch.mock.calls).toEqual([
    ['/settings/two-factor/qr-code', ASKED],
    ['/settings/two-factor/secret-key', ASKED],
  ])
})

test('fetchRecoveryCodes gives the eight codes', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json(200, CODES))
  expect(await fetchRecoveryCodes()).toEqual(CODES)
  expect(fetch.mock.calls).toEqual([['/settings/two-factor/recovery-codes', ASKED]])
})

test('an answer it has no use for throws TwoFactorRequestError with its status', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json(500, { message: 'Server Error' }))
  await expect(fetchRecoveryCodes()).rejects.toEqual(expect.objectContaining({ name: 'TwoFactorRequestError', status: 500 }))
})

test('whilePageShown drops on pagehide, restores only on a pageshow from the back/forward cache, and stops when asked', () => {
  const drop = vi.fn()
  const restore = vi.fn()
  const stop = whilePageShown(drop, restore)
  const transition = (type: string, persisted: boolean) => browser.dispatchEvent(Object.assign(new browser.Event(type), { persisted }))
  transition('pagehide', true)
  transition('pageshow', false)
  transition('pageshow', true)
  stop()
  transition('pagehide', true)
  transition('pageshow', true)
  expect([drop.mock.calls.length, restore.mock.calls.length]).toEqual([1, 1])
})

test('401, 404 and 423 send the browser through two-factor.show, replacing the page, once, and give undefined', async () => {
  const visit = vi.spyOn(router, 'visit').mockImplementation(() => undefined)
  const messages = { 401: 'Unauthenticated.', 404: 'Not Found', 423: 'Password confirmation required.' }
  for (const [status, message] of Object.entries(messages)) {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json(Number(status), { message }))
    expect(await fetchSetup(), status).toBeUndefined()
    expect(await fetchRecoveryCodes(), status).toBeUndefined()
  }
  expect(visit.mock.calls).toEqual(Array.from({ length: 6 }, () => ['/settings/two-factor', { replace: true }]))
})
