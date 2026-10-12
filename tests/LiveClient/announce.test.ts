import { visit } from '../InertiaClient/conformance/browser'
import { Live } from '@orieljs/live-client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { startLiveServer, type LiveServer } from './server'

let server: LiveServer
beforeAll(async () => void (server = await startLiveServer()))
afterAll(() => server.close())
beforeEach(() => server?.clear())
afterEach(() => Live.stop())

const $ = (selector: string) => document.querySelector(selector) as HTMLElement
const text = (selector: string) => $(selector).textContent
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
/** Longer than the 100 ms a re-announced message stays out. */
const BACK = 150

async function open(): Promise<void> {
  await visit(`${server.url}/announce`)
  Live.start()
}

async function click(selector: string): Promise<void> {
  $(selector).click()
  await Live.settled()
}

async function keep(message: string): Promise<void> {
  await Live.first()!.call('keep', [message])
}

describe('o:announce', () => {
  test('a message an action brings again is taken out and put back, so screen readers announce it again', async () => {
    await open()
    const region = $('#saved')
    await click('#save')
    expect(text('#saved')).toBe('Saved')
    await click('#save')
    expect(text('#saved')).toBe('')
    await sleep(BACK)
    expect(text('#saved')).toBe('Saved')
    expect($('#saved')).toBe(region)
  })

  test('a new message is left to the morph, and a region without o:announce is never emptied', async () => {
    await open()
    await click('#save')
    expect(text('#saved')).toBe('Saved')
    await click('#save')
    expect(text('#plain')).toBe('Saved')
    await keep('Deleted the tag “Live”.')
    expect(text('#kept')).toBe('Deleted the tag “Live”.')
  })

  test('only actions announce again: an o:model sync or a refresh leaves a kept message alone', async () => {
    await open()
    await keep('Deleted the tag “Live”.')
    ;($('#search') as HTMLInputElement).value = 'li'
    $('#search').dispatchEvent(new window.Event('input', { bubbles: true }))
    await sleep(BACK + 50)
    await Live.settled()
    expect(server.updates.at(-1)!.components[0]!.calls).toEqual([{ method: '$refresh', params: [] }])
    expect(text('#kept')).toBe('Deleted the tag “Live”.')
    await Live.first()!.commit()
    expect(text('#kept')).toBe('Deleted the tag “Live”.')
  })

  test('any action that leaves a kept message in place announces it again', async () => {
    await open()
    await keep('Deleted the tag “Live”.')
    await click('#increment')
    expect(text('#kept')).toBe('')
    await sleep(BACK)
    expect(text('#kept')).toBe('Deleted the tag “Live”.')
  })

  test('an update while a message is out finds it in place: it comes back once, or gives way to a new one', async () => {
    await open()
    await click('#save')
    await click('#save')
    await click('#save')
    expect(text('#saved')).toBe('')
    await sleep(BACK)
    expect(text('#saved')).toBe('Saved')
    expect($('#saved').childNodes).toHaveLength(1)

    await keep('Renamed “Live”.')
    await keep('Renamed “Live”.')
    expect(text('#kept')).toBe('')
    await keep('Deleted “Live”.')
    expect(text('#kept')).toBe('Deleted “Live”.')
    await sleep(BACK)
    expect(text('#kept')).toBe('Deleted “Live”.')
  })
})
