import { visit } from '../InertiaClient/conformance/browser'
import { Live } from '@orieljs/live-client'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest'
import { startLiveServer, type LiveServer } from './server'

let server: LiveServer
beforeAll(async () => void (server = await startLiveServer()))
afterAll(() => server.close())
beforeEach(() => server?.clear())
afterEach(() => Live.stop())

const $ = (selector: string) => document.querySelector(selector) as HTMLElement

test('an action written with $action() sends the arguments the page wrote, with their types', async () => {
  await visit(`${server.url}/typed-actions`)
  Live.start()
  for (const id of ['rename', 'pin', 'increment']) {
    $(`#${id}`).click()
    await Live.settled()
  }
  expect(server.updates.map((update) => update.components[0]!.calls)).toEqual([
    [{ method: 'rename', params: [5, `It's "Live" </p>`] }],
    [{ method: 'pin', params: [7, { tags: ['a'], top: true }] }],
    [{ method: 'increment', params: [] }],
  ])
  expect(JSON.parse($('#calls').textContent!)).toEqual([[5, `It's "Live" </p>`], [7, { tags: ['a'], top: true }], [1]])
})
