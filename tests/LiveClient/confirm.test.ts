import { browserWindow, visit } from '../InertiaClient/conformance/browser'
import { Live } from '@orieljs/live-client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { startLiveServer, type LiveServer } from './server'

let server: LiveServer
beforeAll(async () => void (server = await startLiveServer()))
afterAll(() => server.close())
beforeEach(() => server?.clear())
afterEach(() => {
  Live.stop()
  vi.restoreAllMocks()
  delete dialogs.confirm
  delete dialogs.prompt
})

/** happy-dom has no dialogs: each test gives the answers the user would. */
const dialogs = browserWindow as unknown as { confirm?: (message: string) => boolean; prompt?: (message: string) => string | null }

function confirmAnswers(...answers: boolean[]) {
  const confirm = vi.fn((_message: string) => answers.shift() ?? false)
  dialogs.confirm = confirm
  return confirm
}

function promptAnswers(...answers: Array<string | null>) {
  const prompt = vi.fn((_message: string) => (answers.length > 0 ? answers.shift()! : null))
  dialogs.prompt = prompt
  return prompt
}

const $ = (selector: string) => document.querySelector(selector) as HTMLElement
const log = () => $('#log').textContent

async function open(): Promise<void> {
  await visit(`${server.url}/confirm`)
  Live.start()
}

async function click(selector: string): Promise<void> {
  $(selector).click()
  await Live.settled()
}

function key(target: EventTarget, name: string): KeyboardEvent {
  const event = new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
  target.dispatchEvent(event)
  return event
}

describe('o:confirm', () => {
  test('runs the action once the confirm dialog is accepted, asking with the attribute', async () => {
    await open()
    const confirm = confirmAnswers(true)
    await click('#tag')
    expect(confirm).toHaveBeenCalledExactlyOnceWith('Delete this tag?')
    expect(server.updates).toHaveLength(1)
    expect(server.updates[0]!.components[0]!.calls).toEqual([{ method: 'remove', params: ['tag'] }])
    expect(log()).toBe('tag')
  })

  test('a dismissed dialog runs nothing and sends nothing', async () => {
    await open()
    const confirm = confirmAnswers(false)
    await click('#tag')
    expect(confirm).toHaveBeenCalledOnce()
    expect(server.updates).toHaveLength(0)
    expect(log()).toBe('')
  })

  test('an empty o:confirm asks "Are you sure?", and \\n in the message is a line break', async () => {
    await open()
    const confirm = confirmAnswers(true, true)
    await click('#default')
    await click('#lines')
    expect(confirm.mock.calls).toEqual([['Are you sure?'], ['Delete the post?\nIts comments go too.']])
    expect(log()).toBe('default,lines')
  })

  test('a dismissed action stops the event: the actions around it do not run; an accepted one lets it go on', async () => {
    await open()
    confirmAnswers(false, true)
    await click('#inner')
    expect(server.updates).toHaveLength(0)
    await click('#inner')
    expect(log()).toBe('inner,row')
  })

  test('the modifiers are checked first: a key that does not match asks nothing', async () => {
    await open()
    const confirm = confirmAnswers(false, true)
    key($('#key'), 'a')
    expect(confirm).not.toHaveBeenCalled()
    key($('#key'), 'Enter')
    await Live.settled()
    expect(confirm).toHaveBeenCalledOnce()
    expect(server.updates).toHaveLength(0)
  })

  test('-once is used up by the action, not by a dismissed dialog', async () => {
    await open()
    const confirm = confirmAnswers(false, true, true)
    await click('#once')
    expect(server.updates).toHaveLength(0)
    await click('#once')
    expect(server.updates).toHaveLength(1)
    expect(log()).toBe('once')
    await click('#once')
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(server.updates).toHaveLength(1)
  })

  test('-once with a prompt: a wrong answer leaves the action for the next try', async () => {
    await open()
    const prompt = promptAnswers('delete', 'DELETE', 'DELETE')
    await click('#typed-once')
    await click('#typed-once')
    await click('#typed-once')
    expect(prompt).toHaveBeenCalledTimes(2)
    expect(server.updates).toHaveLength(1)
    expect(log()).toBe('typed-once')
  })

  test('a -window directive asks too', async () => {
    await open()
    const confirm = confirmAnswers(false, true)
    key(window, 'Escape')
    await Live.settled()
    expect(server.updates).toHaveLength(0)
    key(window, 'Escape')
    await Live.settled()
    expect(confirm.mock.calls).toEqual([['Close everything?'], ['Close everything?']])
    expect(log()).toBe('escape')
  })

  test('on a form: the browser never submits it, and the action is sent only when accepted', async () => {
    await open()
    confirmAnswers(false, true)
    for (const expected of [0, 1]) {
      const event = new window.Event('submit', { bubbles: true, cancelable: true })
      $('#form').dispatchEvent(event)
      await Live.settled()
      expect(event.defaultPrevented).toBe(true)
      expect(server.updates).toHaveLength(expected)
    }
    expect(log()).toBe('form')
  })
})

describe('o:confirm-prompt', () => {
  test('asks with a prompt and runs only on an exact match', async () => {
    await open()
    confirmAnswers()
    const prompt = promptAnswers('delete', '', null, 'DELETE ', 'DELETE')
    for (let i = 0; i < 5; i++) await click('#typed')
    expect(prompt).toHaveBeenCalledTimes(5)
    expect(prompt).toHaveBeenLastCalledWith('Type DELETE to confirm')
    expect(server.updates).toHaveLength(1)
    expect(log()).toBe('typed')
  })

  test('without an expectation it warns and runs nothing, as Livewire does', async () => {
    await open()
    const prompt = promptAnswers('DELETE')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await click('#unexpected')
    expect(warn).toHaveBeenCalledExactlyOnceWith('Live: Must provide expectation with o:confirm.prompt')
    expect(prompt).not.toHaveBeenCalled()
    expect(server.updates).toHaveLength(0)
  })
})
